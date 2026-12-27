export type OneAccount = {
  id: string;
  defaultWorkspaceId: string;
  username: string;
  oneNumber?: string;
  enabled: boolean;
  profile?: { displayName?: string };
};

export type KeySummary = {
  id: string;
  serialNumber: string;
  status: "active" | "revoked";
  createdAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
};
export type AdminKey = KeySummary & { userId: string; workspaceId: string; username: string };

export function formatOneNumber(value?: string) {
  return typeof value === "string" && /^[1-9]\d{8}$/.test(value) ? `ONE ${value.slice(0, 3)} ${value.slice(3, 6)} ${value.slice(6)}` : "";
}

// The display number is never a binding key. A former workspace or a reused
// username must not contribute to a current account's device count or actions.
export function accountScope(user: Pick<OneAccount, "id" | "defaultWorkspaceId">, workspaceId = user.defaultWorkspaceId) {
  return JSON.stringify([user.id, workspaceId]);
}

export function keyInventory(users: OneAccount[], devices: AdminKey[]) {
  const owners = new Map(users.map(user => [accountScope(user), user]));
  const counts = new Map<string, number>();
  const rows = devices.map(device => {
    const scope = JSON.stringify([device.userId, device.workspaceId]);
    const owner = owners.get(scope);
    if (owner) counts.set(scope, (counts.get(scope) ?? 0) + 1);
    return { device, owner, scope };
  });
  function search(query: string) {
    const term = query.normalize("NFKC").trim().toLowerCase();
    // A full ONE number takes priority over a numeric legacy serial. For an
    // exact device lookup a nickname must never pull in someone else's Key.
    const exact = term && !/^(?:one)?\d{9}$/.test(term.replace(/\s/g, ""))
      ? rows.find(({ device }) => device.serialNumber.normalize("NFKC").trim().toLowerCase() === term)
      : undefined;
    const matchesKey = (row: typeof rows[number]) => exact ? row === exact :
      matchesAccount(row.owner, term, row.device.serialNumber);
    const matchedScopes = new Set(rows.filter(matchesKey).filter(row => row.owner).map(row => row.scope));
    const matchesUser = (user: OneAccount) => matchedScopes.has(accountScope(user)) ||
      (!exact && matchesAccount(user, term));
    return { exact, matchesKey, matchesUser };
  }
  return { owners, counts, rows, search };
}

export function adminOwnerLabel(user: OneAccount) {
  const nickname = user.profile?.displayName?.trim();
  return [nickname && `昵称 ${nickname}`, `登录名 ${user.username}`, formatOneNumber(user.oneNumber)].filter(Boolean).join(" · ");
}

export function matchesIssuedKey(user: OneAccount, serial: string, device: Omit<AdminKey, "username">, credentialId: string) {
  return Boolean(credentialId) && device?.id === credentialId && device.status === "active" &&
    device.userId === user.id && device.workspaceId === user.defaultWorkspaceId && device.serialNumber === serial;
}

export function matchesAccount(user: OneAccount | undefined, query: string, serialNumber = "") {
  const term = query.normalize("NFKC").trim().toLowerCase();
  if (!term) return true;
  const compact = term.replace(/\s/g, "");
  // A pasted number must not match another person's username or serial number.
  const digits = /^(?:one)?(\d{9})$/.exec(compact)?.[1];
  if (digits) return user?.oneNumber === digits;
  if (/^one\d+$/.test(compact)) return Boolean(user?.oneNumber?.startsWith(compact.slice(3)));
  if (/^\d{1,8}$/.test(compact) && user?.oneNumber?.startsWith(compact)) return true;
  return [user?.username, user?.profile?.displayName, serialNumber]
    .some(field => field?.normalize("NFKC").toLowerCase().includes(term));
}
