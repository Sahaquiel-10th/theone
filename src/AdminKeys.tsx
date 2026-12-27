import { useEffect, useRef, useState, type FormEvent } from "react";
import { Usb } from "lucide-react";
import { confirmAction } from "./ConfirmAction";
import { Pagination, SearchPicker } from "./SettingsControls";
import { adminOwnerLabel, formatOneNumber, matchesAccount, matchesIssuedKey, type AdminKey, type keyInventory, type OneAccount } from "./oneNumber";
import type { api } from "./oneApi";

type Credential = { version: 1; deviceId: string; privateKeyRaw: string; publicKeyRaw: string };
type Props = {
  inventory: ReturnType<typeof keyInventory>;
  initialScope: string;
  initialDeviceId?: string;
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

export function OneKeysTab({ inventory, initialScope, initialDeviceId, request, reload }: Props) {
  const [scope, setScope] = useState(initialScope);
  const [deviceId, setDeviceId] = useState(initialDeviceId);
  const [serialNumber, setSerialNumber] = useState("");
  const [notice, setNotice] = useState("");
  const [revokeNotice, setRevokeNotice] = useState("");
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
  const owner = inventory.owners.get(scope);
  const selected = deviceId ? undefined : owner;
  const lookup = inventory.search(search);
  const matches = inventory.rows.filter(row =>
    (!scope || scope === row.scope) && (!deviceId || (owner && row.device.id === deviceId)) && lookup.matchesKey(row));
  const matching = matches.filter(row => status === "all" || row.device.status === status);

  // Search and explicit assignment are mutually exclusive. Never silently
  // choose the first account, even after a refresh removes the selection.
  function selectOwner(next: string, query = "") {
    if (busy) return;
    if (scope !== next) setSerialNumber("");
    setScope(next);
    setDeviceId(undefined);
    setSearch(query);
    if (next) setStatus("all");
    setPage(1);
    setNotice("");
    setRevokeNotice("");
  }

  async function provision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const serial = serialNumber.trim();
    const signal = lifetime.current?.signal;
    if (busy || !selected?.enabled || search || !serial || !signal || event.currentTarget.querySelector("dialog[open]")) return;
    setBusy(true);
    try {
      if (!await confirmAction({ title: "初始化 ONE Key", message: adminOwnerLabel(selected), details: [`设备编号 ${serial}`, "凭证只下载一次，请确认账号和设备。"], confirmLabel: "确认并下载" }, signal)) return;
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
      if (!await confirmAction({
        title: "挂失这把 ONE Key？", message: `设备编号 ${device.serialNumber}`,
        details: [
          adminOwnerLabel(owner),
          `绑定于 ${new Date(device.createdAt).toLocaleDateString("zh-CN")} · ${device.lastUsedAt ? "最近使用 " + new Date(device.lastUsedAt).toLocaleString("zh-CN") : "尚未使用"}`,
          "请核对 ONE 号和设备编号。挂失后仅这把 Key 无法登录，其他 Key 仍可使用。"
        ], confirmLabel: "确认挂失", danger: true
      }, signal)) return;
      setRevokeNotice(`正在挂失 ${device.serialNumber}…`);
      const result = await request<{ device: Pick<AdminKey, "id" | "status"> }>(`/api/admin/one-keys/${encodeURIComponent(device.id)}/revoke`, { method: "POST" });
      if (result?.device?.id !== device.id || result.device.status !== "revoked") {
        setRevokeNotice(`暂未确认 ${device.serialNumber} 的挂失结果，请刷新后核对设备状态。`);
        return;
      }
      setRevokeNotice(`${device.serialNumber} 已挂失`);
      await reload().catch(() => setRevokeNotice(`${device.serialNumber} 已挂失，列表刷新失败，请刷新页面。`));
    } catch (error) { setRevokeNotice(`${error instanceof Error ? error.message : "暂未确认挂失结果"}。请刷新后核对 ${device.serialNumber} 的状态。`); }
    finally { setBusy(false); }
  }

  return <div className="admin-grid one-key-admin">
    <form className="admin-form" onSubmit={provision}>
      <h3><Usb size={17} />初始化 ONE Key</h3>
      <div>绑定用户<SearchPicker label="绑定用户" value={selected ? scope : ""} onChange={value => selectOwner(value)}
        options={Array.from(inventory.owners, ([value, user]) => ({
          value, label: user.profile?.displayName || user.username,
          hint: [formatOneNumber(user.oneNumber), user.profile?.displayName && `登录名 ${user.username}`, !user.enabled && "停用"].filter(Boolean).join(" · "),
          matches: query => matchesAccount(user, query)
        }))} />
      </div>
      {selected && <p className="hint">{adminOwnerLabel(selected)}{!selected.enabled && " · 已停用，无法绑定新设备"}</p>}
      <label>设备编号<input maxLength={80} placeholder="输入未使用过的设备编号" disabled={busy || !selected?.enabled} value={serialNumber} onChange={event => setSerialNumber(event.target.value)} /></label>
      <p className="hint">私钥只下载一次，服务端仅存公钥。普通 U 盘可复制，不等同于安全芯片。</p>
      <button className="primary" disabled={busy || !selected?.enabled || !serialNumber.trim()}>生成并下载凭证</button>
      {notice && <div role="status" className="notice">{notice}</div>}
    </form>
    <div className="table">
      {!scope && <FactoryInventory request={request} />}
      {revokeNotice && <div role="status" className="notice">{revokeNotice}</div>}
      {scope && <div className="key-owner-filter"><strong>{owner ? adminOwnerLabel(owner) : "账号或空间已变更，请重新选择"}</strong>
        {deviceId && owner && <button className="secondary" disabled={busy} onClick={() => selectOwner(scope)}>该账号全部 Key</button>}
        <button className="secondary" disabled={busy} onClick={() => selectOwner("")}>全部账号</button></div>}
      <div className="ops-list-toolbar">
        <label>搜索账号或设备<input type="search" disabled={busy} value={search} placeholder="昵称、登录名、ONE 号或设备编号" onChange={event => selectOwner("", event.target.value)} /></label>
        <label>Key 状态<select value={status} disabled={busy} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="active">正常使用</option><option value="revoked">已挂失 / 归档</option><option value="all">全部</option>
        </select></label>
        <span>{matching.length} 把</span>
      </div>
      {matching.slice((page - 1) * 20, page * 20).map(({ device, owner }) => <div className="table-row" key={device.id}>
        <span><strong>{device.serialNumber}</strong><small>{owner ? adminOwnerLabel(owner) : "账号与空间待核对"}</small></span>
        <span>{device.status === "active" ? "正常" : "已挂失 / 归档"}<small>绑定于 {new Date(device.createdAt).toLocaleDateString("zh-CN")}</small><small>{device.lastUsedAt ? `最近使用 ${new Date(device.lastUsedAt).toLocaleString("zh-CN")}` : "尚未使用"}</small></span>
        {owner && device.status === "active" && <button className="danger" aria-label={`挂失 ${device.serialNumber}`} disabled={busy} onClick={() => revoke(device, owner)}>挂失</button>}
      </div>)}
      <Pagination page={page} size={20} total={matching.length} onChange={setPage} />
      {!matching.length && (matches.length
        ? <p className="hint">有 {matches.length} 把 Key 被状态筛选隐藏。<button type="button" className="secondary" onClick={() => { setStatus("all"); setPage(1); }}>显示全部状态</button></p>
        : <p className="hint">{deviceId ? "设备或归属已变更，请重新核对账号。" : "没有符合条件的 Key"}</p>)}
    </div>
  </div>;
}

const factoryState = {reserved:"待重插复检",ready:"可激活",active:"已激活",revoked:"已挂失"};
type MadeKey = {serial:string;createdAt:string;status:keyof typeof factoryState};

function FactoryInventory({request}:Pick<Props,"request">) {
  const [items,setItems]=useState<MadeKey[]>([]);
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(1);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const visible=items.filter(row=>row.serial.includes(query.trim().toUpperCase()));
  async function refresh(){
    if(busy)return;
    setBusy(true);
    setError("");
    try {
      const result=await request<{items:MadeKey[]}>("/api/factory/inventory",{method:"POST",body:"{}"});
      setItems(result.items);
    }catch{
      setItems([]);
      setError("暂时无法读取制盘记录。请保持管理员 Key 连接，点刷新重试。");
    }finally{setBusy(false);}
  }
  return <details className="factory-inventory" onToggle={e=>{if(e.currentTarget.open)void refresh();}}>
    <summary>我的制盘记录</summary>
    <p className="hint">新盘由 ONE 制作器自动领号，重插复检通过后即可激活。已激活的 Key 可在下方按编号查找并挂失。</p>
    <div className="ops-list-toolbar">
      <label>按设备编号筛选<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} /></label>
      <button type="button" className="secondary" disabled={busy} onClick={refresh}>{busy?"读取中…":"刷新"}</button>
    </div>
    {error ? <p role="alert">{error}</p> : !busy && !visible.length ? <p className="hint">{query?"没有找到对应记录":"还没有制盘记录"}</p> :
      visible.slice((page-1)*8,page*8).map(row=><div className="table-row" key={row.serial}>
        <span><strong>{row.serial}</strong><small>{new Date(row.createdAt).toLocaleString("zh-CN")}</small></span>
        <span>{factoryState[row.status]}</span>
      </div>)}
    <Pagination page={page} size={8} total={visible.length} onChange={setPage} />
  </details>;
}
