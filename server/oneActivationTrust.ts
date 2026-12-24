// ONLY public material. Never commit a ticket, a device credential or a user ID.
import inventory from "./oneUsbGrants.json" with {type:"json"};

export function validateUsbGrants(rows: readonly {serial:string;digest:string}[]) {
  const serials = new Set<string>(), digests = new Set<string>();
  for (const row of rows) {
    if (Object.keys(row).length !== 2 || typeof row.serial !== "string" ||
        !/^ONE-USB-[A-Z0-9]{4,20}-(?:[AB]|[0-9]{4})$/.test(row.serial) ||
        typeof row.digest !== "string" || !/^[a-f0-9]{64}$/.test(row.digest) ||
        serials.has(row.serial) || digests.has(row.digest)) {
      throw new Error("Invalid or duplicate ONE USB inventory entry");
    }
    serials.add(row.serial);
    digests.add(row.digest);
  }
  return rows;
}

export const activationTrust = {
  appId: "wx2bc83fb7b03cd3d1",
  verificationKey: "MCowBQYDK2VwAyEAIHrYvhLWlVOzozSLDbG4QsSbB0Nn3H6Yc6Ixr3HxC1w=",
  grants: validateUsbGrants(inventory)
} as const;
