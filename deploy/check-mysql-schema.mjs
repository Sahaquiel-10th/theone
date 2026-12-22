#!/usr/bin/env node
// Read-only deployment gate. This script never issues DDL/DML or prints credentials.
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import mysql from "mysql2/promise";
import { pendingWork } from './pending-work.mjs';

const args = process.argv.slice(2);
if (args.length !== 0 && (args.length !== 2 || args[0] !== "--env" || !path.isAbsolute(args[1]))) {
  console.error("Usage: node deploy/check-mysql-schema.mjs [--env /absolute/path/to/ONE/.env]");
  process.exit(2);
}

let connection;
try {
  const envFile = args[1] || "/srv/theone/shared/.env";
  const config = dotenv.parse(fs.readFileSync(envFile, "utf8"));
  if (config.DB_PROVIDER === "json") {
    console.log("ONE uses JSON storage; MySQL schema gate is not applicable.");
  } else {
    if (config.DB_PROVIDER !== "mysql" || config.MYSQL_DATABASE !== "theone_prod") throw new Error("ONE_DATABASE_SCOPE_INVALID");
    const port = Number(config.MYSQL_PORT || "3306");
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("ONE_DATABASE_PORT_INVALID");
    connection = await mysql.createConnection({
      host: config.MYSQL_HOST || "127.0.0.1", port,
      user: config.MYSQL_USER, password: config.MYSQL_PASSWORD,
      database: "theone_prod", connectTimeout: 5000, multipleStatements: false
    });
    const [versions] = await connection.execute({ sql: "SELECT version FROM schema_migrations WHERE version = 2 LIMIT 1", timeout: 5000 });
    if (!versions.length) throw new Error("ONE_SCHEMA_V2_REQUIRED");
    // Legacy username upserts could leave a stale SQL primary key. Stop
    // before switching the running service, without printing any account data.
    const [inconsistentUsers] = await connection.execute({
      sql: "SELECT 1 FROM users WHERE NOT (CAST(id AS BINARY) <=> CAST(JSON_UNQUOTE(JSON_EXTRACT(record_json, '$.id')) AS BINARY)) LIMIT 1",
      timeout: 5000
    });
    if (inconsistentUsers.length) throw new Error("ONE_ACCOUNT_ID_REVIEW_REQUIRED");
    // LIMIT 0 validates the exact application-readable column shape without reading users' data.
    await connection.execute({ sql: "SELECT id, workspace_id, user_id, parent_id, lookup_key, record_json, created_at, updated_at FROM chat_operations LIMIT 0", timeout: 5000 });
    const [operations] = await connection.execute({ sql: "SELECT JSON_UNQUOTE(JSON_EXTRACT(record_json, '$.workRun.state')) AS state, COUNT(*) AS total FROM chat_operations WHERE JSON_UNQUOTE(JSON_EXTRACT(record_json, '$.status')) = 'pending' GROUP BY state", timeout: 5000 });
    const [usage] = await connection.execute({ sql: "SELECT JSON_UNQUOTE(JSON_EXTRACT(record_json, '$.status')) AS state, COUNT(*) AS total FROM model_usage_records WHERE JSON_UNQUOTE(JSON_EXTRACT(record_json, '$.status')) IN ('pending', 'needs_review') GROUP BY state", timeout: 5000 });
    const { active: pendingOperations, queued } = pendingWork(operations);
    const pendingModels = Number(usage.find(row => row.state === "pending")?.total || 0);
    const reviews = Number(usage.find(row => row.state === "needs_review")?.total || 0);
    console.log(`ONE schema v2: ready; pending chat operations: ${pendingOperations}; pending model calls: ${pendingModels}; billing reviews: ${reviews}.`);
    if (queued) console.log(`ONE durable queue: ${queued} unstarted tasks preserved; these require Key-verified resume and do not block restart.`);
    if (pendingOperations > 0 || pendingModels > 0) throw new Error("ONE_ACTIVE_REQUESTS_WAIT_BEFORE_RESTART");
    const [executions] = await connection.execute({ sql: "SELECT COUNT(*) AS active FROM execution_tasks WHERE JSON_UNQUOTE(JSON_EXTRACT(record_json, '$.status')) NOT IN ('queued', 'completed', 'failed', 'cancelled')", timeout: 5000 });
    if (Number(executions[0].active)) throw new Error('ONE_LOCAL_EXECUTIONS_WAIT_BEFORE_RESTART');
    const [sharingSchema] = await connection.execute({ sql: "SELECT version FROM schema_migrations WHERE version = 3 LIMIT 1", timeout: 5000 });
    if (sharingSchema.length) {
      const [sharingRuns] = await connection.execute({ sql: "SELECT COUNT(*) AS pending FROM public_runs WHERE JSON_UNQUOTE(JSON_EXTRACT(record_json, '$.status')) = 'running'", timeout: 5000 });
      if (Number(sharingRuns[0].pending)) throw new Error("ONE_PUBLIC_REQUESTS_WAIT_BEFORE_RESTART");
      console.log("ONE sharing schema v3: ready; no running public questions.");
    } else console.log("ONE sharing schema v3: not installed; public sharing stays unavailable. Private workspace is unaffected.");
    if (reviews > 0) console.log("Review unresolved billing records in the ONE admin usage panel; this gate does not modify them.");
    console.log("Read-only preflight passed. No database records or schema were changed.");
  }
} catch (error) {
  const safeCode = typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code)
    ? error.code
    : typeof error?.message === "string" && /^ONE_[A-Z0-9_]+$/.test(error.message) ? error.message : "ONE_PREFLIGHT_FAILED";
  console.error(`ONE MySQL preflight blocked: ${safeCode}. Keep the current service running; verify the migration and pending requests with the operator.`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end().catch(() => undefined);
}
