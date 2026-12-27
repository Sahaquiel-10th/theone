import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, Ticket, Usb } from "lucide-react";
import {
  batchState, batchTitle, deadline, FactoryAdmin, FactoryRecord, factoryState, normalized,
  Refresh, shortBatchId, time, useFactoryList, type Batch, type MadeKey
} from "./FactoryAdmin";
import { confirmAction } from "./ConfirmAction";
import { ReissueDialog, type ReissueTarget } from "./ReissueDialog";
import { Pagination } from "./SettingsControls";
import { adminOwnerLabel, formatOneNumber, keyNumber, type AdminKey, type keyInventory, type OneAccount } from "./oneNumber";
import { KEY_LOST_EVENT, SESSION_EVENT, type api } from "./oneApi";

type Props = {
  inventory: ReturnType<typeof keyInventory>;
  initialScope: string;
  initialDeviceId?: string;
  request: typeof api;
  reload: () => Promise<void>;
};
type Bound = Props["inventory"]["rows"][number];
const pageSize = 12;
const sources = { legacy: "历史设备", scan: "扫码激活", supplier: "供应商制盘", self: "自行制盘", factory: "制作器" };
type Device = {
  serial: string; status: MadeKey["status"]; source?: keyof typeof sources;
  bound?: Bound; made?: MadeKey;
};

function retiredSerial(made?: MadeKey) {
  return made?.readyAt && made.status !== "reserved" ? made.replaces : undefined;
}

// A stale directory, missing owner or missing server permission must not turn
// a legacy device, ordinary loss report or the current admin Key into a test unit.
export function reissueTarget(row: Device): ReissueTarget | undefined {
  const { device, owner } = row.bound ?? {};
  const made = row.made;
  if (made?.canReissue !== true || !device || !owner || device.isCurrent !== false ||
    device.source !== "factory" || device.userId !== owner.id || device.workspaceId !== owner.defaultWorkspaceId ||
    device.serialNumber !== made.serial || row.serial !== made.serial || device.status !== made.status ||
    !made.readyAt || !made.hardwareRecorded || made.replaces) return;
  const stage = made.reissueStatus;
  if (stage === undefined) {
    if (made.status !== "active" || made.replacedBy) return;
  } else if ((stage !== "pending" && stage !== "reserved") || made.status !== "revoked" ||
    !!made.replacedBy !== (stage === "reserved")) return;
  return { serial: made.serial, owner: adminOwnerLabel(owner), stage, expectedRevision: made.reissueRevision ?? 0 };
}

// The factory ledger is scoped to the operator. Only an exact issuance serial can
// connect a binding to that ledger. A batch never falls back to the full directory.
export function deviceRows(inventory: Props["inventory"], made: MadeKey[], batchId?: string) {
  const bySerial = new Map(inventory.rows.map(row => [row.device.serialNumber, row]));
  const result: Device[] = [];
  for (const item of made) {
    if (batchId !== undefined && item.batchId !== batchId) continue;
    // Inventory and bindings refresh independently. Never attach the retired
    // owner to a newly released Key or leave a stale binding in the fallback list.
    const retired = retiredSerial(item);
    if (retired && bySerial.get(retired)?.device.source === "factory") bySerial.delete(retired);
    const binding = bySerial.get(item.serial);
    const bound = binding?.device.source === "factory" && (item.status === "active" || item.status === "revoked") ? binding : undefined;
    if (bound) bySerial.delete(item.serial);
    result.push({
      serial: item.serial, made: item, bound, source: item.batchId ? "supplier" : "self",
      status: item.status === "revoked" ? item.status : bound?.device.status ?? item.status
    });
  }
  if (batchId === undefined) {
    for (const bound of bySerial.values()) {
      const { serialNumber: serial, status, source } = bound.device;
      result.push({ serial, status, source, bound });
    }
  }
  return result.sort((a, b) => (b.bound?.device.createdAt ?? b.made!.createdAt).localeCompare(a.bound?.device.createdAt ?? a.made!.createdAt));
}

function sourceName(row: Device) {
  const origin = row.source ? sources[row.source] : "来源待核对";
  return row.made?.batchId ? (row.made.batchLabel ? "供应商 · " + row.made.batchLabel : origin) + " · " + shortBatchId(row.made.batchId) : origin;
}

export function matchDevices(rows: Device[], inventory: Props["inventory"], query: string) {
  const term = normalized(query);
  if (!term) return rows;
  const lookup = inventory.search(term);
  const accountNumber = /^(?:one)?\d{9}$/.test(term.replace(/\s/g, ""));
  const exactSerial = !accountNumber && rows.some(row => normalized(row.serial) === term);
  if (!accountNumber && !exactSerial) {
    const replacements = rows.filter(row => normalized(retiredSerial(row.made) ?? "") === term);
    if (replacements.length) return replacements;
  }
  return rows.filter(row => {
    if (lookup.exact) return row.bound === lookup.exact;
    if (exactSerial) return normalized(row.serial) === term;
    return (row.bound && lookup.matchesKey(row.bound)) ||
      (!accountNumber && [row.serial, retiredSerial(row.made) ?? "", sourceName(row)].some(field => normalized(field).includes(term)));
  });
}

export function batchEmptyMessage(batch: Batch, now: number) {
  if (batch.used) return "这批已领号，但暂时没有读到对应设备。请刷新核对，避免重复制盘。";
  const state = batchState(batch, now);
  if (state === "已停用") return "这批制盘码已停用，没有领号记录。";
  if (state === "已过期") return "这批制盘码已过期，没有领号记录。";
  return "这批制盘码还没有领号。供应商用此码制作后，设备会显示在这里。";
}

export function OneKeysTab(props: Props) {
  const [codes, setCodes] = useState(false);
  useEffect(() => {
    // Drop any freshly issued, single-view code on logout, navigation or loss of Key.
    const clear = () => setCodes(false);
    window.addEventListener(SESSION_EVENT, clear);
    window.addEventListener(KEY_LOST_EVENT, clear);
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener(SESSION_EVENT, clear);
      window.removeEventListener(KEY_LOST_EVENT, clear);
      window.removeEventListener("pagehide", clear);
    };
  }, []);
  return <section className="one-key-admin" aria-label="ONE Key 管理">
    <div className="key-switch" role="group" aria-label="管理范围">
      <button type="button" aria-pressed={!codes} onClick={() => setCodes(false)}><Usb size={16}/>设备管理</button>
      <button type="button" aria-pressed={codes} onClick={() => setCodes(true)}><Ticket size={16}/>供应商制盘码</button>
    </div>
    {codes ? <FactoryAdmin request={props.request} devices={(batch, back) =>
      <DeviceList key={batch.id} {...props} initialScope="" initialDeviceId={undefined} batch={batch} back={back} />
    }/> : <DeviceList {...props} />}
  </section>;
}

function DeviceList({ inventory, initialScope, initialDeviceId, request, reload, batch, back }: Props & { batch?: Batch; back?: () => void }) {
  const [scope, setScope] = useState(initialScope);
  const [deviceId, setDeviceId] = useState(initialDeviceId);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [reissue, setReissue] = useState<ReissueTarget>();
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const { rows, loading, error, refresh } = useFactoryList<MadeKey>(request, "inventory", batch?.id);
  const owner = inventory.owners.get(scope);
  const devices = useMemo(() => deviceRows(inventory, rows, batch?.id), [inventory, rows, batch?.id]);
  const scoped = devices.filter(row => (!scope || (owner && scope === row.bound?.scope)) && (!deviceId || (owner && row.bound?.device.id === deviceId)));
  const matching = matchDevices(scoped, inventory, search).filter(row =>
    (!status || row.status === status) && (!source || (source === "factory" ? row.made || row.source === "factory" : row.source === source)));
  const filtered = !!(search || status || source);
  function clearFilters() {
    setSearch(""); setStatus(""); setSource(""); setPage(1);
  }

  async function reloadDevices() {
    refresh();
    await reload().then(() => setInvalid(false)).catch(() => setInvalid(true));
  }

  async function revoke(device: AdminKey, owner: OneAccount) {
    const signal = lifetime.current?.signal;
    if (busy || invalid || !signal || device.isCurrent || device.status !== "active" || device.userId !== owner.id || device.workspaceId !== owner.defaultWorkspaceId) return;
    const number = keyNumber(device);
    setBusy(true);
    try {
      if (!await confirmAction({
        title: "挂失这把 ONE Key？", message: "设备编号 " + number,
        details: [
          ...(number !== device.serialNumber ? ["原号 " + device.serialNumber] : []),
          adminOwnerLabel(owner),
          "绑定于 " + time(device.createdAt) + " · " + (device.lastUsedAt ? "最近使用 " + time(device.lastUsedAt) : "尚未使用"),
          "请核对 ONE 号和设备编号。挂失后仅这把 Key 无法登录，其他 Key 仍可使用。"
        ], confirmLabel: "确认挂失", danger: true
      }, signal) || signal.aborted) return;
      setNotice("正在挂失 " + number + "…");
      const result = await request<{ device: Pick<AdminKey, "id" | "status"> }>("/api/admin/one-keys/" + encodeURIComponent(device.id) + "/revoke", {
        method: "POST", signal: deadline(signal)
      });
      if (signal.aborted) return;
      if (result?.device?.id !== device.id || result.device.status !== "revoked") throw new Error();
      setNotice(number + " 已挂失");
      await reloadDevices();
    } catch {
      if (signal.aborted) return;
      setNotice("未确认 " + number + " 的挂失结果，请先核对最新状态。");
      await reloadDevices();
    } finally { if (!signal.aborted) setBusy(false); }
  }

  return <section className="factory-view" aria-label={batch ? "本批次设备" : "设备管理"}>
    {batch && <div className="key-breadcrumb">
      <button type="button" autoFocus onClick={back}><ArrowLeft size={14} />返回制盘码</button>
      <span aria-hidden="true">/</span><strong>{batchTitle(batch)}</strong>
    </div>}
    {scope && <div className="key-breadcrumb"><strong>{owner ? adminOwnerLabel(owner) : "账号或空间已变更，请重新选择"}</strong>
      {deviceId && owner && <button type="button" disabled={busy} onClick={() => { setDeviceId(undefined); clearFilters(); }}>该账号全部 Key</button>}
      <button type="button" disabled={busy} onClick={() => { setScope(""); setDeviceId(undefined); clearFilters(); }}>全部账号</button></div>}
    <div className="factory-filter">
      <input aria-label="搜索账号或设备" type="search" disabled={busy} value={search} placeholder="设备编号、原号、ONE 号、昵称或登录名"
        onChange={event => { setSearch(event.target.value); setPage(1); }} />
      {!batch && <select aria-label="设备来源" disabled={busy} value={source} onChange={event => { setSource(event.target.value); setPage(1); }}>
        <option value="">全部来源</option>
        {Object.entries(sources).map(([id, text]) => <option key={id} value={id}>{id === "factory" ? "所有制盘记录" : text}</option>)}
      </select>}
      <select aria-label="设备状态" value={status} disabled={busy} onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">全部状态</option>
        {Object.entries(factoryState).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
      <Refresh loading={loading} disabled={busy} refresh={async () => {
        setBusy(true); setNotice(""); await reloadDevices(); setBusy(false);
      }} />
    </div>
    {notice && <p role="status" className="key-message">{notice}</p>}
    {invalid && <p role="alert">绑定状态未能更新，已暂停挂失和返工。请点刷新重试。</p>}
    {error && <p role="alert">{batch ? "未能读取本批次设备。" : "制盘记录读取失败，目前只显示已绑定设备。"}请确认管理员 Key 已连接，点刷新重试。</p>}
    {!(batch && (error || loading)) && <>
      <div className="key-result-count" role="status">
        <span>{batch ? "仅本批次" : scope ? "当前账号" : error ? "已绑定设备" : "全部设备"} · {filtered && matching.length + " / "}{scoped.length} 把</span>
        {filtered && <button type="button" onClick={clearFilters}>清除筛选</button>}
      </div>
      {batch && scoped.length > 0 && scoped.length < batch.used &&
        <p role="alert">这批已领 {batch.used} 把，设备记录不完整，请刷新核对。</p>}
      {matching.slice((page - 1) * pageSize, page * pageSize).map(row =>
        <DeviceRow key={row.bound?.device.id ?? row.serial} row={row} disabled={busy || invalid || loading}
          revoke={revoke} reissue={setReissue} />)}
      <Pagination page={page} size={pageSize} total={matching.length} onChange={setPage} />
      {!loading && !matching.length && <p className="key-empty">{filtered ? "没有匹配的设备，试试清除筛选。" :
        batch ? batchEmptyMessage(batch, Date.now()) :
          deviceId ? "设备或归属已变更，请重新核对账号。" : "暂无设备记录。"}</p>}
    </>}
    {batch && loading && <p role="status">正在读取本批次设备…</p>}
    {reissue && <ReissueDialog target={reissue} request={request} close={message => {
      setReissue(undefined);
      if (message) {
        // A successful revocation (including a lost response) leaves the active list.
        if (status === "active") { setStatus(""); setSearch(reissue.serial); setPage(1); }
        setNotice(message);
        setBusy(true);
        void reloadDevices().finally(() => setBusy(false));
      }
    }}/>}
  </section>;
}

function DeviceRow({ row, disabled, revoke, reissue }: {
  row: Device; disabled: boolean; revoke: (device: AdminKey, owner: OneAccount) => void;
  reissue: (target: ReissueTarget) => void;
}) {
  const [open, setOpen] = useState(false);
  const { made, bound, status } = row;
  const { device, owner } = bound ?? {};
  const number = device ? keyNumber(device) : row.serial;
  const boundStatus = status === "active" || status === "revoked";
  const target = open && reissueTarget(row);
  return <article className="key-item">
    <div className="key-item-line">
      <button type="button" className="key-disclosure key-device-summary" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronDown size={15} />
        <span><strong>{number}</strong>{number !== row.serial && <small>原号 {row.serial}</small>}<small>{sourceName(row)}</small></span>
        <span>{owner ? <>
          {owner.profile?.displayName || owner.username} {formatOneNumber(owner.oneNumber)}
          {owner.profile?.displayName && <small>登录名 {owner.username}</small>}
        </> : boundStatus ? "账号与空间待核对" : "尚未绑定"}</span>
        <span><strong>{factoryState[status]}</strong>
          {made?.reissueStatus && <small>{{ pending: "待返工", reserved: "返工待复检", replaced: "已返工" }[made.reissueStatus]}</small>}
          {device?.isCurrent && <small>请换另一把管理员 Key 挂失</small>}
          {device ? <small>绑定于 {time(device.createdAt)}</small>
          : made && <small>领号于 {time(made.createdAt)}</small>}</span>
      </button>
      {device?.isCurrent && <small className="key-current">本机使用中</small>}
      {owner && device && !device.isCurrent && status === "active" && <button type="button" className="danger" aria-label={"挂失 " + number}
        disabled={disabled} onClick={() => revoke(device, owner)}>挂失</button>}
    </div>
    {open && <div className="key-expanded">
      <div>
        {device && <span>{device.lastUsedAt ? "最近使用 " + time(device.lastUsedAt) : "尚未使用"}</span>}
        {device?.revokedAt && <small>{time(device.revokedAt)} 已挂失</small>}
        {!made && <small>{row.source === "legacy" ? "历史设备沿用原绑定，管理编号和原号都可搜索。" : "暂无制盘详情"}</small>}
      </div>
      {made && <FactoryRecord row={made} />}
      {target && <button type="button" disabled={disabled} onClick={() => reissue(target)}>
        {target.stage ? "重新生成返工码" : "生成返工码"}
      </button>}
    </div>}
  </article>;
}
