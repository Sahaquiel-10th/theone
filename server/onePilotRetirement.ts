import {verify} from "node:crypto";
import {revokeDevice} from "./oneKeyService.js";
import {uid} from "./security.js";
import type {Database} from "./types.js";

// One-time return of the personal H1-A sample for resale. This offline receipt
// is a public signature from the returned Key. No HTTP or admin override.
const serial = "ONE-USB-1223-A";
const receipt = "Hs0moIhvKs07RPwj-e5g7bObGn5-vkd-9cToZ3FBLxZeo7xntj9N3Tc1GpyNRrKMf0Vhhrh315csqpMuQF4fAw";

export function retireSignedPilot(db: Database, signature=receipt) {
  const matches=db.oneKeyDevices.filter(d=>d.serialNumber===serial);
  if(matches.length!==1) return;
  const d=matches[0];
  if(d.status!=="active" || d.accessScope!=="personal") return;
  const {userId,workspaceId}=d;
  if(!db.users.some(u=>u.id===userId && u.enabled && u.role==="admin" && u.defaultWorkspaceId===workspaceId &&
      u.wechatBinding?.workspaceId===workspaceId) ||
    !db.workspaces.some(w=>w.id===workspaceId && w.kind!=="company" && w.status==="active") ||
    !db.workspaceMembers.some(m=>m.userId===userId && m.workspaceId===workspaceId && m.role==="owner" && m.status!=="disabled") ||
    !db.oneKeyDevices.some(k=>k.id!==d.id && k.userId===userId && k.workspaceId===workspaceId &&
      k.status==="active" && k.accessScope===undefined)) return;
  const body=JSON.stringify(["ONE-RETIRE-PILOT-V1",serial,d.id,d.publicKey]);
  try {
    if(!verify(null,Buffer.from(body),d.publicKey,Buffer.from(signature,"base64url"))) return;
  } catch { return; }
  const {revokedAt}=revokeDevice(db,d.id);
  db.auditLogs.push({id:uid("aud"),workspaceId,actorUserId:userId,action:"one-key.pilot-retired",
    targetType:"one_key_device",targetId:d.id,createdAt:revokedAt});
}
