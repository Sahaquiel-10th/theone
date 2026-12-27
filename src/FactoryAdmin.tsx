import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, Copy, Plus, RefreshCw } from "lucide-react";
import { confirmAction, type Confirmation } from "./ConfirmAction";
import { ApiError, type api } from "./oneApi";
import { Pagination, SettingsDialog } from "./SettingsControls";

type Request = typeof api;
export type Batch = {
  id: string; label: string; limit: number; used: number; remaining: number; ready: number;
  activated: number; createdAt: string; expiresAt: string; revokedAt?: string;
  archivedAt?: string; deletedAt?: string; updatedAt?: string;
};
export const factoryState = { reserved: "待重插复检", ready: "待扫码激活", active: "已激活", revoked: "已挂失" };
export type MadeKey = {
  serial: string; createdAt: string; readyAt?: string; status: keyof typeof factoryState;
  profile?: "the-one-v1"; batchId?: string; batchLabel?: string; gift?: "standard-monthly";
  giftGrantedAt?: string; giftAlreadyGranted?: boolean; hardwareRecorded?: boolean;
  formatted?: boolean; canReissue?: boolean; reissueRevision?: number;
  reissueStatus?: "pending" | "reserved" | "replaced"; replacedBy?: string; replaces?: string;
};
const pageSize = 8;
const confirmed = { "X-ONE-Factory-Confirm": "yes" };
export function deadline(lifetime: AbortSignal) {
  const timeout = AbortSignal.timeout(20000);
  return AbortSignal.any ? AbortSignal.any([lifetime, timeout]) : timeout;
}
export const time = (value: string) => new Date(value).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short", hour12: false });
export const normalized = (value: string) => value.normalize("NFKC").toLowerCase().trim();
export const shortBatchId = (id: string) => "#" + id.slice(-8).toUpperCase();
export const batchTitle = (row: Batch) => row.label + " · " + shortBatchId(row.id);

export function batchState(item: Batch, now: number) {
  if (item.revokedAt) return "已停用";
  if (Date.parse(item.expiresAt) <= now) return "已过期";
  return item.remaining > 0 ? "可使用" : "已用完";
}

const groups = { current: "使用中", ended: "已结束", archived: "已归档", deleted: "回收站" };
type Group = keyof typeof groups;
type SectionView = { open: boolean; page: number; expanded?: string };
export function batchGroup(row: Batch, now: number): Group {
  if (row.deletedAt) return "deleted";
  if (row.archivedAt) return "archived";
  const state = batchState(row, now);
  return state === "可使用" || (state === "已用完" && row.used > row.ready) ? "current" : "ended";
}

export function useFactoryList<T>(request: Request, path: "codes" | "inventory", batchId?: string) {
  const [rows, setRows] = useState<T[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setLoading(true);
    setError(false);
    request<{ items: T[] }>("/api/factory/" + path, {
      method: "POST", body: JSON.stringify({ batchId }), cache: "no-store", signal: deadline(signal)
    }).then(result => {
      if (!Array.isArray(result?.items)) throw new Error();
      if (!signal.aborted) setRows(result.items);
    }).catch(() => {
      if (!signal.aborted) { setError(true); setRows([]); }
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, path, request, batchId]);
  return { rows, loading, error, refresh: () => { setLoading(true); setRevision(n => n + 1); } };
}

export function Refresh({ loading, refresh, disabled }: { loading: boolean; refresh: () => void; disabled?: boolean }) {
  return <button type="button" disabled={loading || disabled} onClick={refresh}>
    <RefreshCw size={14} />{loading ? "读取中…" : "刷新"}</button>;
}

type Operation = "revoke" | "archive" | "restore" | "delete";
function confirmation(row: Batch, op: Operation): Confirmation {
  const common = { message: batchTitle(row) };
  switch (op) {
    case "revoke":
      return { ...common, title: "永久停用这批制盘码？", danger: true, confirmLabel: "确认停用", details: [
        "已领号 " + row.used + " / " + row.limit + " 把，待复检 " + (row.used - row.ready) + " 把。",
        "供应商将无法再领号或复检。请先处理待复检的设备。", "已复检的盘仍可激活，已激活的盘不受影响。"
      ] };
    case "delete":
      return { ...common, title: "将未使用的制盘码移入回收站？", danger: true, confirmLabel: "移入回收站",
        details: ["这批尚未领号。移入后永久停用该码，之后只能恢复记录。"] };
    case "archive":
      return { ...common, title: "归档这批制盘码？", confirmLabel: "确认归档", details: ["归档后仍可查阅设备，已领号的设备和赠送权益不受影响。"] };
    case "restore":
      return { ...common, title: "恢复这条记录？", confirmLabel: "恢复记录",
        details: [row.deletedAt ? "恢复后可在「已结束」中查看，制盘码仍为停用状态。" : "恢复后保留原有状态，已停用的制盘码无法再次启用。"] };
  }
}

export function factoryFeedback(error: unknown) {
  if (!(error instanceof ApiError)) return;
  if (error.code === "CONFLICT") return "这批的状态已经变化，请刷新核对后再试。";
  if (error.code === "QUOTA") return "数量不能少于已领号的设备数。请刷新核对已领数量。";
  if (error.code === "BUSY") return "这批还有制盘操作未完成，稍后刷新核对。";
  if (error.code === "INVALID") return "请核对名称、数量和有效期。";
  if (error.status === 429) return "操作过于频繁，请稍后再试。";
  if (error.status === 403) return "请确认管理员 Key 已连接，并核对这批制盘码的归属。";
}

export function FactoryAdmin({ request, devices }: {
  request: Request; devices: (batch: Batch, back: () => void) => ReactNode;
}) {
  const { rows, loading, error, refresh } = useFactoryList<Batch>(request, "codes");
  const [editing, setEditing] = useState<Batch | "new">();
  const [selected, setSelected] = useState<Batch>();
  const [sections, setSections] = useState<Partial<Record<Group, SectionView>>>({});
  const [previous, setPrevious] = useState("");
  const returnTo = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (previous && !selected && !loading) {
      returnTo.current?.focus();
      setPrevious("");
    }
  }, [previous, selected, loading]);
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(Date.now);
  const lifetime = useRef<AbortController>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);
  const busy = loading || !!pending;
  async function change(row: Batch, op: Operation) {
    const signal = lifetime.current?.signal;
    if (!signal || busy) return;
    setPending(row.id);
    setNotice("");
    try {
      if (!await confirmAction(confirmation(row, op), signal) || signal.aborted) return;
      const { item } = await request<{ item: Batch }>("/api/factory/codes/" + op, {
        method: "POST", headers: confirmed, body: JSON.stringify({ id: row.id }), signal: deadline(signal), cache: "no-store"
      });
      if (signal.aborted) return;
      if (item?.id !== row.id || !({
        revoke: item.revokedAt, delete: item.deletedAt && item.revokedAt, archive: item.archivedAt,
        restore: !item.archivedAt && !item.deletedAt && (!row.deletedAt || item.revokedAt)
      })[op]) throw new Error();
      const outcome = { revoke: "已停用", archive: "已归档", delete: "已移入回收站", restore: "已恢复记录" };
      setNotice(batchTitle(row) + " " + outcome[op] + "，可在「" + groups[batchGroup(item, Date.now())] + "」查看。");
      refresh();
    } catch (err) {
      if (signal.aborted) return;
      setNotice(batchTitle(row) + " · " + (factoryFeedback(err) || "操作结果待确认。请先核对最新状态，再决定是否重试。"));
      refresh();
    } finally { if (!signal.aborted) setPending(""); }
  }

  if (selected) return devices(selected, () => { setPrevious(selected.id); setSelected(undefined); refresh(); });
  const visible = rows.filter(row => [batchTitle(row), row.id].some(value => normalized(value).includes(normalized(query))));
  return <section className="factory-view" aria-label="供应商制盘码">
    <div className="factory-filter">
      <input aria-label="搜索供应商或批次" type="search" value={query} placeholder="搜索供应商、批次名或批次号"
        onChange={e => { setQuery(e.target.value); setSections({}); }} />
      <Refresh loading={loading} refresh={() => { setNotice(""); refresh(); }} disabled={!!pending} />
      <button className="primary" type="button" disabled={busy || error} onClick={() => { setNotice(""); setEditing("new"); }}>
        <Plus size={15} />生成制盘码</button>
    </div>
    {notice && <p role="status" className="key-message">{notice}</p>}
    {error ? <p role="alert">暂时无法读取制盘码。请确认管理员 Key 已连接，点刷新重试。</p> :
      !visible.length && !loading ? <p className="key-empty">{query ? "没有匹配的批次，试试供应商名称或批次号。" :
        "还没有制盘码。点「生成制盘码」，为供应商分配制作数量和有效期。"}</p> :
        (Object.keys(groups) as Group[]).map(group => {
          const items = visible.filter(row => batchGroup(row, now) === group);
          if (!items.length) return null;
          const { open, page, expanded } = sections[group] ?? { open: !!query || group === "current", page: 1 };
          const current = Math.min(page, Math.ceil(items.length / pageSize));
          function update(changes: Partial<SectionView>) {
            setSections(old => ({ ...old, [group]: { open, page: current, expanded, ...changes } }));
          }
          return <section className="key-section" key={group}>
            <button type="button" className="key-disclosure key-section-toggle" aria-expanded={open} onClick={() => update({ open: !open })}>
              <ChevronDown size={15} />{groups[group]}<span>{items.length}</span>
            </button>
            {open && <div>
              {items.slice((current - 1) * pageSize, current * pageSize).map(row =>
                <BatchRow key={row.id} row={row} now={now} busy={busy} pending={pending === row.id}
                  open={expanded === row.id} toggle={() => update({ expanded: expanded === row.id ? undefined : row.id })}
                  edit={() => { setNotice(""); setEditing(row); }} change={op => void change(row, op)}
                  showButton={<button type="button" ref={previous === row.id ? returnTo : undefined}
                    disabled={busy} aria-label={"查看设备 " + batchTitle(row)}
                    onClick={() => { setSelected(row); setNotice(""); }}>查看设备</button>} />)}
              <Pagination page={current} size={pageSize} total={items.length} onChange={next => update({ page: next })} />
            </div>}
          </section>;
        })}
    {editing && <CodeDialog request={request} row={editing === "new" ? undefined : editing}
      close={() => setEditing(undefined)} saved={item => {
        setQuery(""); setSections({}); setNow(Date.now()); refresh();
        if (editing !== "new") {
          setEditing(undefined);
          setNotice(batchTitle(item) + " 已更新，可在「" + groups[batchGroup(item, Date.now())] + "」查看。");
        }
      }} stale={message => {
        setEditing(undefined); setNotice(message); refresh();
      }} uncertain={() => {
        setEditing(undefined); setQuery(""); setSections({}); refresh();
        setNotice(editing === "new" ? "未确认是否生成。请核对最新记录。若新增了未保存的码，请先停用再重新生成。" :
          "未确认是否修改成功。请先核对「" + batchTitle(editing) + "」的数量和到期时间，避免重复延期。");
      }} />}
  </section>;
}

function BatchRow({ row, busy, pending, now, open, toggle, showButton, edit, change }: {
  row: Batch; busy: boolean; pending: boolean; now: number; open: boolean; toggle: () => void;
  showButton: ReactNode; edit: () => void; change: (op: Operation) => void;
}) {
  const state = batchState(row, now);
  const ended = batchGroup(row, now) === "ended";
  return <article className="key-item">
    <div className="key-item-line">
      <button type="button" className="key-disclosure key-batch-summary" aria-expanded={open} onClick={toggle}>
        <ChevronDown size={15} />
        <span><strong>{row.label}</strong><small>{shortBatchId(row.id)}</small></span>
        <span><strong>{state}</strong><small>{row.revokedAt ? time(row.revokedAt) + " 停用" : time(row.expiresAt) + " 到期"}</small></span>
        <span>已领 {row.used} / {row.limit}<small>复检通过 {row.ready} · 已激活 {row.activated}</small></span>
      </button>
      {showButton}
    </div>
    {open && <div className="key-expanded">
      <div>
        <span>{time(row.createdAt)} 生成{row.updatedAt && " · " + time(row.updatedAt) + " 更新"}</span>
        <small>{state === "可使用" ? "剩余 " + row.remaining + " 把 · " : ""}待复检 {row.used - row.ready} 把
          {row.used > row.ready && (row.revokedAt ? " · 已停用，无法复检" : state === "已过期" ? " · 延期后才能复检" : " · 已领号的盘仍可复检")}</small>
      </div>
      <div className="factory-actions">
        {pending && <span role="status">处理中…</span>}
        {row.deletedAt || row.archivedAt
          ? <button type="button" disabled={busy} onClick={() => change("restore")}>恢复记录</button>
          : <>
            {!row.revokedAt && <button type="button" disabled={busy} onClick={edit}>编辑</button>}
            {ended && row.used === row.ready && <button type="button" disabled={busy} onClick={() => change("archive")}>归档</button>}
            {!row.revokedAt && <button type="button" className="danger" disabled={busy} onClick={() => change("revoke")}>停用</button>}
          </>}
        {!row.deletedAt && row.used === 0 &&
          <button type="button" className="danger" disabled={busy} onClick={() => change("delete")}>移入回收站</button>}
      </div>
    </div>}
  </article>;
}

function CodeDialog({ row, request, close, saved, stale, uncertain }: {
  row?: Batch; request: Request; close: () => void; saved: (item: Batch) => void; stale: (message: string) => void; uncertain: () => void;
}) {
  const [label, setLabel] = useState(row?.label ?? "");
  const [limit, setLimit] = useState(row ? String(row.limit) : "");
  const [days, setDays] = useState(row ? "0" : "30");
  const unchanged = row && label.trim() === row.label && Number(limit) === row.limit && Number(days) === 0;
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ code: string; item: Batch }>();
  const [copied, setCopied] = useState<"ok" | "failed">();
  const [message, setMessage] = useState("");
  const lifetime = useRef<AbortController>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  async function save(e: FormEvent) {
    e.preventDefault();
    const signal = lifetime.current?.signal;
    if (!signal || busy || !label.trim() || issued || unchanged) return;
    setBusy(true);
    setMessage("");
    try {
      const body = { label: label.trim(), limit: Number(limit), ...(row
        ? { id: row.id, expectedUpdatedAt: row.updatedAt ?? row.createdAt, extendDays: Number(days) }
        : { validDays: Number(days) }) };
      const result = await request<{ code?: string; item: Batch }>(row ? "/api/factory/codes/update" : "/api/factory/codes/create", {
        method: "POST", headers: confirmed, body: JSON.stringify(body), cache: "no-store", signal: deadline(signal)
      });
      if (signal.aborted) return;
      if (!result?.item?.id || result.item.label !== body.label || result.item.limit !== body.limit) throw new Error();
      if (row) {
        if (row.id !== result.item.id || (Number(days) > 0 && !(Date.parse(result.item.expiresAt) > Date.parse(row.expiresAt)))) throw new Error();
      } else {
        if (typeof result.code !== "string" || !result.code) throw new Error();
        setIssued({ code: result.code, item: result.item });
      }
      saved(result.item);
    } catch (e) {
      if (signal.aborted) return;
      const feedback = factoryFeedback(e);
      if (row && e instanceof ApiError && (e.code === "CONFLICT" || e.code === "QUOTA")) {
        stale(batchTitle(row) + (e.code === "QUOTA" ? " 数量不能少于已领号的设备数。" : " 批次状态有变化。") + "请核对最新记录后重新编辑。");
      } else if (feedback) setMessage(feedback);
      else uncertain();
    }
    finally { if (!signal.aborted) setBusy(false); }
  }
  async function copy() {
    if (!issued) return;
    setMessage("");
    try { await navigator.clipboard.writeText(issued.code); setCopied("ok"); }
    catch { setCopied("failed"); }
  }
  return <SettingsDialog title={issued ? "制盘码已生成" : row ? "编辑制盘码" : "生成制盘码"} className="factory-dialog" onClose={() => {
    if (busy) return;
    if (issued && copied !== "ok") setMessage("关闭后无法再查看制盘码。请先复制，或手动保存后点「已保存，关闭」。");
    else close();
  }}>
    {issued ? <div className="factory-dialog-content">
      <strong>{batchTitle(issued.item)}</strong>
      <p>可制作 {issued.item.limit} 把，{time(issued.item.expiresAt)} 到期。</p>
      <code className="factory-secret" translate="no">{issued.code}</code>
      <p role="status">{message || (copied === "failed" ? "未能自动复制，请选中上面的制盘码手动复制。" :
        copied === "ok" ? "已复制。请通过私密渠道交给指定供应商。" : "制盘码仅在这里显示一次，请先复制并妥善保管。关闭后无法再次查看。")}</p>
      <div className="factory-actions">
        <button type="button" className="secondary" onClick={close}>已保存，关闭</button>
        <button type="button" className="primary" onClick={copy}>
          {copied === "ok" ? <Check size={16} /> : <Copy size={16} />}{copied === "ok" ? "再次复制" : "复制制盘码"}</button>
      </div>
    </div> : <form className="factory-dialog-content" onSubmit={save}>
      {row && <p>批次 {shortBatchId(row.id)} · 已领 {row.used} 把 · {time(row.expiresAt)} 到期</p>}
      <label>供应商或批次<input required data-dialog-focus autoComplete="off" maxLength={60} placeholder="例如 远山科技 · 首批" value={label}
        onChange={e => setLabel(e.target.value)} disabled={busy} /></label>
      <div className="factory-pair">
        <label>可制作数量（把）<input required type="number" min={Math.max(1, row?.used ?? 0)} max="10000" step="1" value={limit} placeholder="1–10000"
          onChange={e => setLimit(e.target.value)} disabled={busy} /></label>
        <label>{row ? "延长有效期（天）" : "有效期（天）"}<input required type="number" min={row ? 0 : 1} max="365" step="1" value={days}
          onChange={e => setDays(e.target.value)} disabled={busy} /></label>
      </div>
      {row ? <p>原码不变，数量不能少于已领号的设备数。填 0 保留到期日。{Date.parse(row.expiresAt) <= Date.now() ?
        "这批已过期，延期从现在起算，供应商可继续使用原码。" : "延期从原到期日起算。"}</p> : <>
        <p>每领一个新设备号占用一个名额，同一笔制作重试不重复占用。过期或停用后，供应商无法继续领号或复检。</p>
        <p>盘名 The One，使用 ONE 图标。每把首次激活赠 1 个月普通会员（99 元档）。</p>
      </>}
      {message && <p role="alert">{message}</p>}
      <div className="factory-actions">
        <button type="button" className="secondary" disabled={busy} onClick={close}>取消</button>
        <button type="submit" className="primary" disabled={busy || !label.trim() || !limit || !days || unchanged}>{busy ? "提交中…" : row ? "保存修改" : "确认生成"}</button>
      </div>
    </form>}
  </SettingsDialog>;
}

export function FactoryRecord({ row }: { row: MadeKey }) {
  return <div className="factory-row">
    <div><strong>{time(row.createdAt)} 领号</strong>
      {row.profile === "the-one-v1" && <small>The One · ONE 图标 · {row.readyAt ? "复检通过" : "待复检"}</small>}
      {row.hardwareRecorded && <small>已记录硬件标识</small>}
      {row.formatted && <small>已换新卷标识</small>}
      {row.replaces && row.readyAt && row.status === "ready" &&
        <small>已按新货入库，待买家扫码激活。原账号已解绑。</small>}
      {row.replaces && <small>返工前编号 {row.replaces}</small>}
      {row.replacedBy && <small>返工后编号 {row.replacedBy}</small>}
    </div>
    <div>{row.gift === "standard-monthly" ? <>
      <strong>普通会员 1 个月 · 99 元档</strong>
      <small>{row.giftAlreadyGranted ? "原账号已领取，不重复赠送" : row.giftGrantedAt ? time(row.giftGrantedAt) + " 已发放" :
        row.status === "active" || row.status === "revoked" ? "发放状态待核对" :
        row.replaces ? "新买家首次激活时发放，原账号不重复领取" : "首次激活时发放"}</small>
    </> : <small>无随盘赠送记录</small>}</div>
  </div>;
}
