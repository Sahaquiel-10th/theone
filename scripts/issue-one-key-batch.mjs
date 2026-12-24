// Run on a trusted ONE workstation. Only grants.json (public inventory) may be
// imported into the server. slots/ contains unique bearer tickets, NEVER commit it.
import { randomBytes, createHash } from "node:crypto";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve, isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const {values:{batch, count, out}} = parseArgs({options:{
  batch:{type:"string"}, count:{type:"string"}, out:{type:"string"}
}});
if (!batch || !/^[A-Z0-9]{4,20}$/.test(batch) || !count || !/^[1-9]\d{0,3}$/.test(count) || !out || !isAbsolute(out)) {
  throw new Error("Usage: node scripts/issue-one-key-batch.mjs --batch BATCHID --count 1..9999 --out /private/new-directory");
}
const dir = resolve(out);
const repo = realpathSync(fileURLToPath(new URL("../",import.meta.url)));
const rel = relative(repo,realpathSync(dirname(dir)));
if (!(rel===".." || rel.startsWith(".."+sep)) || dir.startsWith("/Volumes/")) {
  throw new Error("Use a new private local directory outside the ONE checkout and off removable media");
}
process.umask(0o077);
mkdirSync(dir,{mode:0o700}); // never append, resume or overwrite a previous batch
const grants=[];
for(let i=1;i<=Number(count);i++){
  const serial="ONE-USB-"+batch+"-"+String(i).padStart(4,"0");
  const ticket=randomBytes(32).toString("base64url");
  const slot=resolve(dir,"slots",serial,".one");
  mkdirSync(slot,{recursive:true,mode:0o700});
  writeFileSync(resolve(slot,"activation-ticket.json"),JSON.stringify({version:1,ticket}),{flag:"wx",mode:0o600});
  grants.push({serial,digest:createHash("sha256").update(ticket).digest("hex")});
}
writeFileSync(resolve(dir,"grants.json"),JSON.stringify(grants,null,2)+"\n",{flag:"wx",mode:0o600});
console.log("Created %d unique slots. Register only grants.json before writing USBs. Keep slots private.",grants.length);
