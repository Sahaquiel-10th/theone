// One-device maintenance from the production console only. No environment
// credentials, HTTP endpoint or startup action. Stop the cached writer first.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import mysql from "mysql2/promise";
import { changeKeyAdminAccess } from "../server/oneKeyAccess.js";
import { factorySerial } from "../server/oneKeyMedia.js";
import type { Database, OneKeyDevice } from "../server/types.js";

class Rejected extends Error {}
function requireMatch(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Rejected(reason);
}

function requireStopped() {
  const state = execFileSync("/usr/bin/systemctl", ["show", "theone.service",
    "-p", "LoadState", "-p", "ActiveState", "-p", "SubState"], {encoding:"utf8"}).split("\n");
  requireMatch(["LoadState=loaded", "ActiveState=inactive", "SubState=dead"].every(s => state.includes(s)), "SERVICE_NOT_STOPPED");
}

type Connection = Pick<mysql.Connection, "beginTransaction" | "commit" | "rollback" | "execute">;
export async function operate(conn: Connection, args: string[], stopped = requireStopped) {
  const [mode, serialNumber, fingerprint, version] = args, revision = Number(version);
  requireMatch(args.length === 4 && ["check","grant","remove"].includes(mode) && factorySerial.test(serialNumber)
    && /^[a-f0-9]{64}$/.test(fingerprint) && Number.isSafeInteger(revision) && revision >= 0 && String(revision) === version,
    "usage: admin-key.ts check|grant|remove SERIAL SHA256_OF_PUBLIC_PEM CURRENT_REVISION");
  if (mode !== "check") stopped();
  await conn.beginTransaction();
  try {
    // Only project ownership metadata. Never load the user's full JSON record.
    const [rows] = await conn.execute<mysql.RowDataPacket[]>(`
      SELECT d.record_json AS target, d.workspace_id AS workspaceId, d.user_id AS userId,
        u.record_json->>'$.id' AS ownerId, u.record_json->>'$.role' AS ownerRole,
        u.record_json->>'$.enabled' AS enabled, u.record_json->>'$.defaultWorkspaceId' AS home,
        u.record_json->>'$.wechatBinding.workspaceId' AS linked,
        w.record_json->>'$.id' AS spaceId, w.record_json->>'$.kind' AS kind, w.record_json->>'$.status' AS spaceStatus,
        m.record_json->>'$.userId' AS memberId, m.record_json->>'$.workspaceId' AS memberSpace,
        m.record_json->>'$.role' AS memberRole, m.record_json->>'$.status' AS memberStatus
      FROM one_key_devices d JOIN users u ON u.id=d.user_id JOIN workspaces w ON w.id=d.workspace_id
      JOIN workspace_members m ON m.workspace_id=d.workspace_id AND m.user_id=d.user_id
      WHERE d.lookup_key=? FOR UPDATE`, [serialNumber]);
    requireMatch(rows.length === 1, "NO_UNIQUE_BINDING");
    const r = rows[0], target: OneKeyDevice = r.target;
    const {id, userId, workspaceId} = target;
    requireMatch(id && userId && workspaceId && userId === r.userId && workspaceId === r.workspaceId &&
      target.serialNumber === serialNumber && target.status === "active" && target.accessScope === "personal" &&
      createHash("sha256").update(target.publicKey).digest("hex") === fingerprint, "KEY_MISMATCH");
    requireMatch((target.adminRevision ?? 0) === revision, "STALE_REVISION");
    requireMatch(r.ownerId === userId && r.ownerRole === "admin" && r.enabled === "true" &&
      r.home === workspaceId && r.linked === workspaceId && r.spaceId === workspaceId && r.spaceStatus === "active" &&
      (r.kind === null || r.kind === "personal") && r.memberId === userId && r.memberSpace === workspaceId &&
      r.memberRole === "owner" && (r.memberStatus === null || r.memberStatus === "active"), "OWNER_MISMATCH");
    const [originals] = await conn.execute<mysql.RowDataPacket[]>(`
      SELECT record_json AS original FROM one_key_devices WHERE user_id=? AND workspace_id=?
      AND record_json->>'$.status'='active' AND record_json->'$.accessScope' IS NULL LIMIT 1 FOR UPDATE`, [userId, workspaceId]);
    const primary: OneKeyDevice | undefined = originals[0]?.original;
    requireMatch(primary?.id && primary.id !== id && primary.userId === userId && primary.workspaceId === workspaceId
      && primary.status === "active" && primary.accessScope === undefined, "NO_PRIMARY");
    const db = {
      users:[{id:userId, role:r.ownerRole, enabled:true, defaultWorkspaceId:r.home, wechatBinding:{workspaceId:r.linked}}],
      workspaces:[{id:workspaceId, kind:r.kind ?? undefined, status:r.spaceStatus}],
      workspaceMembers:[{userId, workspaceId, role:r.memberRole, status:r.memberStatus ?? undefined}],
      oneKeyDevices:[target,primary], auditLogs:[], deviceChallenges:[], oneTimeLoginCodes:[]
    } as unknown as Database;
    const granted = !!target.adminGrant;
    const enable = mode === "check" ? !granted : mode === "grant";
    const result = changeKeyAdminAccess(db, {targetId:id, serialNumber, revision, enable,
      issuer:{kind:"operator"}, requestId:"console-" + randomUUID()});
    requireMatch(result.status === 200 && target.adminRevision === revision + 1 &&
      !!target.adminGrant === enable && db.auditLogs.length === 1, "POLICY_REJECTED");
    if (mode === "check") {
      await conn.rollback();
      return {mode, serialNumber, revision, granted};
    }

    const audit = db.auditLogs[0];
    requireMatch(audit.workspaceId === workspaceId && audit.targetId === id, "AUDIT_MISMATCH");
    const [update] = await conn.execute<mysql.ResultSetHeader>(`
      UPDATE one_key_devices SET record_json=JSON_SET(
        ${enable ? "JSON_SET(record_json, '$.adminGrant', CAST(? AS JSON))" : "JSON_REMOVE(record_json, '$.adminGrant')"},
        '$.adminRevision', CAST(? AS UNSIGNED))
      WHERE lookup_key=? AND user_id=? AND workspace_id=? AND record_json->>'$.id'=?
        AND COALESCE(record_json->>'$.adminRevision','0')=?`,
      [...(enable ? [JSON.stringify(target.adminGrant)] : []), revision+1, serialNumber, userId, workspaceId, id, version]);
    requireMatch(update.affectedRows === 1, "UPDATE_FAILED");
    for (const table of ["one_time_login_codes","device_challenges"]) {
      await conn.execute(`UPDATE ${table} SET record_json=JSON_SET(record_json, '$.usedAt', ?)
        WHERE workspace_id=? AND parent_id=? AND record_json->>'$.deviceId'=? AND record_json->'$.usedAt' IS NULL`,
        [audit.createdAt, workspaceId, id, id]);
    }
    await conn.execute(`INSERT INTO audit_logs (id, workspace_id, user_id, record_json, created_at)
      VALUES (?, ?, ?, ?, ?)`, [audit.id, workspaceId, audit.actorUserId ?? null, JSON.stringify(audit), audit.createdAt]);
    const [proof] = await conn.execute<mysql.RowDataPacket[]>(`
      SELECT d.record_json AS target, a.record_json AS receipt FROM one_key_devices d
      JOIN audit_logs a ON a.workspace_id=d.workspace_id WHERE d.lookup_key=? AND a.id=?`, [serialNumber, audit.id]);
    requireMatch(proof.length === 1 && isDeepStrictEqual(proof[0].target, target) &&
      isDeepStrictEqual(proof[0].receipt, JSON.parse(JSON.stringify(audit))), "READBACK_FAILED");
    stopped();
    await conn.commit();
    return {mode, serialNumber, revision:target.adminRevision, granted:enable, auditId:audit.id};
  } catch (error) {
    await conn.rollback();
    throw error;
  }
}

async function main() {
  requireMatch(process.platform === "linux" && process.getuid?.() === 0, "LOCAL_OPERATOR_REQUIRED");
  const conn = await mysql.createConnection({socketPath:"/run/mysqld/mysqld.sock", user:"root", database:"theone_prod"});
  try { console.log(JSON.stringify(await operate(conn, process.argv.slice(2)))); }
  finally { await conn.end(); }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Rejected ? error.message : "OPERATION_FAILED_VERIFY_WITH_CHECK");
    process.exitCode = 1;
  });
}
