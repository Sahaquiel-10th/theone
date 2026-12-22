import { useEffect, useRef, useState, type FormEvent } from "react";
import { Usb } from "lucide-react";
import { confirmAction } from "./ConfirmAction";
import { Pagination, SearchPicker } from "./SettingsControls";
import { formatOneNumber, matchesAccount, matchesIssuedKey, type AdminKey, type keyInventory, type OneAccount } from "./oneNumber";
import type { api } from "./oneApi";

type Credential = { version: 1; deviceId: string; privateKeyRaw: string; publicKeyRaw: string };
type Props = {
  inventory: ReturnType<typeof keyInventory>;
  initialScope: string;
  request: typeof api;
  reload: () => Promise<void>;
};

function downloadCredential(credential: Credential, serial: string) {
  const { version, deviceId, privateKeyRaw, publicKeyRaw } = credential;
  const value = { version, deviceId, privateKeyRaw, publicKeyRaw, serverBaseUrl: window.location.origin };
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${serial}.one-key.json`;
  try { link.click(); } finally { URL.revokeObjectURL(link.href); }
}

const ownerLabel = (user: OneAccount) => [user.username, formatOneNumber(user.oneNumber)].filter(Boolean).join(" · ");

export function OneKeysTab({ inventory, initialScope, request, reload }: Props) {
  const [scope, setScope] = useState(initialScope);
  const [serialNumber, setSerialNumber] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialScope ? "all" : "active");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const selected = inventory.owners.get(scope);
  const matching = inventory.rows.filter(row =>
    (!scope || scope === row.scope) && (status === "all" || row.device.status === status) &&
    matchesAccount(row.owner, search, row.device.serialNumber));

  // Search and explicit assignment are mutually exclusive. Never silently
  // choose the first account, even after a refresh removes the selection.
  function selectOwner(next: string, query = "") {
    if (busy) return;
    if (scope !== next) setSerialNumber("");
    setScope(next);
    setSearch(query);
    if (next) setStatus("all");
    setPage(1);
    setNotice("");
  }

  async function provision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const serial = serialNumber.trim();
    const signal = lifetime.current?.signal;
    if (busy || !selected?.enabled || search || !serial || !signal || event.currentTarget.querySelector("dialog[open]")) return;
    setBusy(true);
    try {
      if (!await confirmAction({ title: "初始化 ONE Key", message: ownerLabel(selected), details: [`绑定序列号：${serial}`, "凭证只下载一次，请确认账号和设备。"], confirmLabel: "确认并下载" }, signal)) return;
      setNotice("");
      const { device, deviceConfig } = await request<{ device: Omit<AdminKey, "username">; deviceConfig: Credential }>("/api/admin/one-keys", {
        method: "POST", body: JSON.stringify({ workspaceId: selected.defaultWorkspaceId, userId: selected.id, serialNumber: serial })
      });
      setSerialNumber("");
      if (!matchesIssuedKey(selected, serial, device, deviceConfig?.deviceId)) {
        setNotice("设备信息与绑定请求不符，已停止下载。请核对设备列表。");
      } else {
        try {
          downloadCredential(deviceConfig, serial);
          setNotice("凭证已生成，请确认下载后放入 U 盘 .one 文件夹。");
        } catch { setNotice("凭证已生成，但下载失败。请先挂失这把 Key，再用新序列号生成凭证。"); }
      }
      setPage(1);
      setStatus("all");
      await reload().catch(() => setNotice(previous => previous + " 列表刷新失败，请刷新页面。"));
    } catch (error) { setNotice(error instanceof Error ? error.message : "初始化失败"); }
    finally { setBusy(false); }
  }

  async function revoke(device: AdminKey, owner: OneAccount) {
    const signal = lifetime.current?.signal;
    if (busy || !signal || device.status !== "active" || device.userId !== owner.id || device.workspaceId !== owner.defaultWorkspaceId) return;
    setBusy(true);
    try {
      if (!await confirmAction({ title: "挂失这把 ONE Key？", message: ownerLabel(owner), details: [`序列号：${device.serialNumber}`, "挂失后这把 Key 将无法登录，其他设备不受影响。"], confirmLabel: "确认挂失", danger: true }, signal)) return;
      await request(`/api/admin/one-keys/${encodeURIComponent(device.id)}/revoke`, { method: "POST" });
      setNotice(`${device.serialNumber} 已挂失`);
      await reload().catch(() => setNotice("已挂失，列表刷新失败，请刷新页面。"));
    } catch (error) { setNotice(error instanceof Error ? error.message : "挂失失败"); }
    finally { setBusy(false); }
  }

  return <div className="admin-grid one-key-admin">
    <form className="admin-form" onSubmit={provision}>
      <h3><Usb size={17} />初始化 ONE Key</h3>
      <div>绑定用户<SearchPicker label="绑定用户" value={scope} onChange={value => selectOwner(value)}
        options={Array.from(inventory.owners, ([value, user]) => ({
          value, label: user.username, hint: [user.profile?.displayName, formatOneNumber(user.oneNumber), !user.enabled && "停用"].filter(Boolean).join(" · "),
          matches: query => matchesAccount(user, query)
        }))} />
      </div>
      {selected && <p className="hint">{ownerLabel(selected)}{!selected.enabled && " · 已停用，无法绑定新设备"}</p>}
      <label>设备序列号<input maxLength={80} placeholder="输入未使用过的序列号" disabled={busy || !selected?.enabled} value={serialNumber} onChange={event => setSerialNumber(event.target.value)} /></label>
      <p className="hint">私钥只下载一次，服务端仅存公钥。普通 U 盘可复制，不等同于安全芯片。</p>
      <button className="primary" disabled={busy || !selected?.enabled || !serialNumber.trim()}>生成并下载凭证</button>
      {notice && <div role="status" className="notice">{notice}</div>}
    </form>
    <div className="table">
      {scope && <div className="key-owner-filter"><strong>{selected ? ownerLabel(selected) : "账号或空间已变更，请重新选择"}</strong>
        <button className="secondary" disabled={busy} onClick={() => selectOwner("")}>全部账号</button></div>}
      <div className="ops-list-toolbar">
        <label>搜索账号或设备<input type="search" disabled={busy} value={search} placeholder="ONE 号、用户名或序列号" onChange={event => selectOwner("", event.target.value)} /></label>
        <label>Key 状态<select value={status} disabled={busy} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="active">正常使用</option><option value="revoked">已挂失 / 归档</option><option value="all">全部</option>
        </select></label>
        <span>{matching.length} 把</span>
      </div>
      {matching.slice((page - 1) * 20, page * 20).map(({ device, owner }) => <div className="table-row" key={device.id}>
        <span><strong>{device.serialNumber}</strong><small>{owner ? ownerLabel(owner) : "账号与空间待核对"}</small></span>
        <span>{device.status === "active" ? "正常" : "已挂失 / 归档"}<small>{device.lastUsedAt ? `最近使用 ${new Date(device.lastUsedAt).toLocaleString("zh-CN")}` : "尚未使用"}</small></span>
        {owner && device.status === "active" && <button className="danger" disabled={busy} onClick={() => revoke(device, owner)}>挂失</button>}
      </div>)}
      <Pagination page={page} size={20} total={matching.length} onChange={setPage} />
      {!matching.length && <p className="hint">没有符合条件的 Key</p>}
    </div>
  </div>;
}
