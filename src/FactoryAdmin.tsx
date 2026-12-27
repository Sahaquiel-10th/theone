import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ChevronDown, Copy, ListChecks, Plus, RefreshCw, Ticket } from "lucide-react";
import { confirmAction } from "./ConfirmAction";
import { ApiError, KEY_LOST_EVENT, SESSION_EVENT, type api } from "./oneApi";
import { Pagination, SettingsDialog } from "./SettingsControls";

type Request = typeof api;
type Batch = {
  id: string; label: string; limit: number; used: number; remaining: number; ready: number;
  activated: number; createdAt: string; expiresAt: string; revokedAt?: string;
};
const factoryState = { reserved: "待重插复检", ready: "可激活", active: "已激活", revoked: "已挂失" };
type MadeKey = {
  serial: string; createdAt: string; readyAt?: string; status: keyof typeof factoryState;
  profile?: "the-one-v1"; batchId?: string; batchLabel?: string; gift?: "standard-monthly";
  giftGrantedAt?: string; hardwareRecorded?: boolean;
};
type Panel = { name: "codes" } | { name: "inventory"; batch?: Batch };

const pageSize = 6;
const confirmed = { "X-ONE-Factory-Confirm": "yes" };
function deadline(lifetime: AbortSignal) {
  const timeout = AbortSignal.timeout(20000);
  return AbortSignal.any ? AbortSignal.any([lifetime, timeout]) : timeout;
}
const time = (value: string) => new Date(value).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short", hour12: false });
const normalized = (value: string) => value.normalize("NFKC").toLowerCase().trim();

export function batchState(item: Batch, now: number) {
  if (item.revokedAt) return "已停用";
  if (Date.parse(item.expiresAt) <= now) return "已过期";
  return item.remaining > 0 ? "可使用" : "已用完";
}

export function madeKeyMatches(row: MadeKey, query: string, status: string, batchId?: string) {
  return (!batchId || row.batchId === batchId) && (!status || row.status === status) &&
    normalized(row.serial + " " + (row.batchLabel ?? (row.batchId ? "供应商" : "自行制作"))).includes(normalized(query));
}

function useFactoryList<T>(request: Request, path: Panel["name"]) {
  const [rows, setRows] = useState<T[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setLoading(true);
    setError(false);
    request<{ items: T[] }>("/api/factory/" + path, { method: "POST", body: "{}", cache: "no-store", signal: deadline(signal) })
      .then(result => {
        if (!Array.isArray(result?.items)) throw new Error();
        if (!signal.aborted) setRows(result.items);
      }).catch(() => { if (!signal.aborted) setError(true); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, path, request]);
  return { rows, setRows, loading, error, refresh: () => setRevision(n => n + 1) };
}

function Refresh({ loading, refresh, disabled }: { loading: boolean; refresh: () => void; disabled?: boolean }) {
  return <button className="secondary" type="button" disabled={loading || disabled} onClick={refresh}>
    <RefreshCw size={14} />{loading ? "读取中…" : "刷新"}</button>;
}

export function FactoryAdmin({ request }: { request: Request }) {
  const [panel, setPanel] = useState<Panel>();
  useEffect(() => {
    const clear = () => setPanel(undefined);
    window.addEventListener(SESSION_EVENT, clear);
    window.addEventListener(KEY_LOST_EVENT, clear);
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener(SESSION_EVENT, clear);
      window.removeEventListener(KEY_LOST_EVENT, clear);
      window.removeEventListener("pagehide", clear);
    };
  }, []);
  return <section className="factory-admin" aria-label="ONE Key 制作管理">
    <div className="factory-nav">
      <button type="button" className="secondary" aria-expanded={panel?.name === "codes"}
        onClick={() => setPanel(panel?.name === "codes" ? undefined : { name: "codes" })}>
        <Ticket size={16} />供应商制盘码<ChevronDown size={14} /></button>
      <button type="button" className="secondary" aria-expanded={panel?.name === "inventory"}
        onClick={() => setPanel(panel?.name === "inventory" ? undefined : { name: "inventory" })}>
        <ListChecks size={16} />我的制盘记录<ChevronDown size={14} /></button>
    </div>
    {panel?.name === "codes" && <SupplierCodes request={request} showBatch={batch => setPanel({ name: "inventory", batch })} />}
    {panel?.name === "inventory" && <FactoryInventory request={request} batch={panel.batch} back={() => setPanel({ name: "codes" })} />}
  </section>;
}

function SupplierCodes({ request, showBatch }: { request: Request; showBatch: (batch: Batch) => void }) {
  const { rows, setRows, loading, error, refresh } = useFactoryList<Batch>(request, "codes");
  const [issuing, setIssuing] = useState(false);
  const [revoking, setRevoking] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [now, setNow] = useState(Date.now);
  const lifetime = useRef<AbortController>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);
  const visible = rows.filter(row => normalized(row.label).includes(normalized(query)));
  const busy = loading || !!revoking;
  async function revoke(row: Batch) {
    const signal = lifetime.current?.signal;
    if (!signal || busy || row.revokedAt) return;
    setRevoking(row.id);
    setNotice("");
    try {
      if (!await confirmAction({
        title: "停用这批制盘码？", message: row.label, danger: true, confirmLabel: "确认停用",
        details: ["生成于 " + time(row.createdAt) + "，已领号 " + row.used + " / " + row.limit + " 把。",
          "停用后不能恢复，供应商无法继续领号或复检。请先确认所有待复检盘都已处理。",
          "已复检通过的盘仍可激活，已激活的盘不受影响。"]
      }, signal) || signal.aborted) return;
      const { item } = await request<{ item: Batch }>("/api/factory/codes/revoke", {
        method: "POST", headers: confirmed, body: JSON.stringify({ id: row.id }), signal: deadline(signal), cache: "no-store"
      });
      if (item?.id !== row.id || !item.revokedAt) throw new Error();
      setRows(old => old.map(value => value.id === row.id ? item : value));
      setNotice("已停用「" + row.label + "」。供应商无法再用该码制盘。");
    } catch {
      if (!signal.aborted) setNotice("未确认「" + row.label + "」的停用结果。请刷新核对状态，再决定是否重试。");
    } finally { if (!signal.aborted) setRevoking(""); }
  }
  return <div className="factory-view">
    <div className="factory-heading">
      <div><h3>供应商制盘码</h3><p>把制作器和制盘码交给供应商即可，无需管理员账号。有效期内可重复输入同一个码。</p></div>
      <button className="primary" type="button" disabled={busy || error} onClick={() => { setNotice(""); setIssuing(true); }}>
        <Plus size={15} />生成制盘码</button>
    </div>
    <div className="factory-filter">
      <input aria-label="搜索供应商或批次" type="search" value={query} placeholder="搜索供应商或批次"
        onChange={e => { setQuery(e.target.value); setPage(1); }} />
      <Refresh loading={loading} refresh={() => { setNotice(""); refresh(); }} disabled={!!revoking} />
    </div>
    {notice && <p role="status" className="notice">{notice}</p>}
    {error ? <p role="alert">暂时无法读取制盘码。请确认管理员 Key 已连接，点刷新重试。</p> :
      !loading && !visible.length ? <p className="hint">{query ? "未找到该批次，试试供应商名称。" : "还没有制盘码。点「生成制盘码」为供应商分配数量。"}</p> :
        visible.slice((page - 1) * pageSize, page * pageSize).map(row => {
          const state = batchState(row, now);
          return <div className="factory-row" key={row.id}>
            <div><strong>{row.label}</strong><small>{row.revokedAt ? time(row.revokedAt) + " 停用" : time(row.expiresAt) + " 到期"}</small>
              <small>{time(row.createdAt)} 生成</small></div>
            <div><strong>{state} · 已领 {row.used} / {row.limit}</strong>
              <small>{state === "可使用" ? "剩余 " + row.remaining + " · " : ""}复检通过 {row.ready} · 已激活 {row.activated}</small>
              {state === "已用完" && <small>已领号的盘仍可复检</small>}</div>
            <div className="factory-actions">
              <button type="button" className="secondary" disabled={busy} onClick={() => showBatch(row)}>查看设备</button>
              {!row.revokedAt && state !== "已过期" &&
                <button type="button" className="danger" disabled={busy} aria-label={"停用 " + row.label} onClick={() => void revoke(row)}>
                  {revoking === row.id ? "处理中…" : "停用"}</button>}
            </div>
          </div>;
        })}
    {!error && <Pagination page={page} size={pageSize} total={visible.length} onChange={setPage} />}
    {issuing && <IssueCode request={request} close={() => setIssuing(false)} created={item => {
      setRows(old => [item, ...old.filter(row => row.id !== item.id)]);
      setQuery(""); setPage(1);
    }} uncertain={() => {
      setIssuing(false);
      setNotice("未确认制盘码是否生成。请核对下方记录。若新增了未保存的码，请先停用它，再重新生成。");
      setQuery(""); setPage(1); refresh();
    }} />}
  </div>;
}

function IssueCode({ request, close, created, uncertain }: {
  request: Request; close: () => void; created: (item: Batch) => void; uncertain: () => void;
}) {
  const [label, setLabel] = useState("");
  const [limit, setLimit] = useState("");
  const [days, setDays] = useState("30");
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
  async function create(e: FormEvent) {
    e.preventDefault();
    const signal = lifetime.current?.signal;
    if (!signal || busy || !label.trim() || issued) return;
    setBusy(true);
    setMessage("");
    try {
      const body = { label: label.trim(), limit: Number(limit), validDays: Number(days) };
      const result = await request<{ code: string; item: Batch }>("/api/factory/codes/create", {
        method: "POST", headers: confirmed, body: JSON.stringify(body), cache: "no-store", signal: deadline(signal)
      });
      if (signal.aborted) return;
      if (typeof result?.code !== "string" || !result.code || !result.item?.id || result.item.label !== body.label || result.item.limit !== body.limit) throw new Error();
      created(result.item);
      setIssued(result);
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof ApiError && e.code === "INVALID") setMessage("请核对名称、数量和有效期后重新生成。");
      else if (e instanceof ApiError && e.status === 429) setMessage("生成过于频繁，稍后再试。");
      else if (e instanceof ApiError && e.status === 403) setMessage("请确认已用管理员 Key 登录后再试。");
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
  return <SettingsDialog title={issued ? "制盘码已生成" : "生成制盘码"} className="factory-dialog" onClose={() => {
    if (busy) return;
    if (issued && copied !== "ok") setMessage("关闭后无法再查看制盘码。请先复制，或手动保存后点「已保存，关闭」。");
    else close();
  }}>
    {issued ? <div className="factory-dialog-content">
      <strong>{issued.item.label}</strong>
      <p>可制作 {issued.item.limit} 把，{time(issued.item.expiresAt)} 到期。</p>
      <code className="factory-secret" translate="no">{issued.code}</code>
      <p role="status">{message || (copied === "failed" ? "未能自动复制，请选中上面的制盘码手动复制。" :
        copied === "ok" ? "已复制。请通过私密渠道交给指定供应商。" : "制盘码仅在这里显示一次，请先复制并妥善保管。关闭后无法再次查看。")}</p>
      <div className="factory-actions">
        <button type="button" className="secondary" onClick={close}>已保存，关闭</button>
        <button type="button" className="primary" onClick={copy}>
          {copied === "ok" ? <Check size={16} /> : <Copy size={16} />}{copied === "ok" ? "再次复制" : "复制制盘码"}</button>
      </div>
    </div> : <form className="factory-dialog-content" onSubmit={create}>
      <label>供应商或批次<input required data-dialog-focus autoComplete="off" maxLength={60} placeholder="例如 远山科技 · 首批" value={label}
        onChange={e => setLabel(e.target.value)} disabled={busy} /></label>
      <div className="factory-pair">
        <label>可制作数量（把）<input required type="number" min="1" max="10000" step="1" value={limit} placeholder="1–10000"
          onChange={e => setLimit(e.target.value)} disabled={busy} /></label>
        <label>有效期（天）<input required type="number" min="1" max="365" step="1" value={days}
          onChange={e => setDays(e.target.value)} disabled={busy} /></label>
      </div>
      <p>每领一个新设备号占用一个名额，同一笔制作重试不重复占用。过期或停用后，供应商无法继续领号或复检。</p>
      <p>盘名 The One，使用 ONE 图标。每把首次激活赠 1 个月普通会员（99 元档）。</p>
      {message && <p role="alert">{message}</p>}
      <div className="factory-actions">
        <button type="button" className="secondary" disabled={busy} onClick={close}>取消</button>
        <button type="submit" className="primary" disabled={busy || !label.trim() || !limit || !days}>{busy ? "正在生成…" : "确认生成"}</button>
      </div>
    </form>}
  </SettingsDialog>;
}

export function FactoryRecord({ row }: { row: MadeKey }) {
  return <div className="factory-row">
    <div><strong>{row.serial}</strong>
      <small>{row.batchLabel ?? (row.batchId ? "供应商" : "自行制作")} · {time(row.createdAt)} 领号</small></div>
    <div><strong>{factoryState[row.status]}</strong>
      {row.profile === "the-one-v1" && <small>The One · ONE 图标 · {row.readyAt ? "复检通过" : "待复检"}</small>}
      {row.hardwareRecorded && <small>已记录硬件标识</small>}
    </div>
    <div>{row.gift === "standard-monthly" ? <>
      <strong>普通会员 1 个月 · 99 元档</strong>
      <small>{row.giftGrantedAt ? time(row.giftGrantedAt) + " 已发放" :
        row.status === "active" || row.status === "revoked" ? "发放状态待核对" : "首次激活时发放"}</small>
    </> : <small>无随盘赠送记录</small>}</div>
  </div>;
}

function FactoryInventory({ request, batch, back }: { request: Request; batch?: Batch; back: () => void }) {
  const { rows, loading, error, refresh } = useFactoryList<MadeKey>(request, "inventory");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const visible = rows.filter(row => madeKeyMatches(row, query, status, batch?.id));
  return <div className="factory-view">
    <div className="factory-heading">
      <div><h3>{batch ? batch.label + " · 制盘记录" : "我的制盘记录"}</h3>
        <p>新盘重插复检通过后即可激活。如需挂失，请在下方按设备编号查找已绑定的 Key。</p></div>
      {batch && <button className="secondary" type="button" onClick={back}>返回制盘码</button>}
    </div>
    <div className="factory-filter">
      <input type="search" aria-label="按设备编号或供应商筛选" placeholder="设备编号、供应商或批次" value={query}
        onChange={e => { setQuery(e.target.value); setPage(1); }} />
      <select aria-label="制盘状态" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
        <option value="">全部状态</option>
        {Object.entries(factoryState).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
      <Refresh loading={loading} refresh={refresh} />
    </div>
    {error ? <p role="alert">暂时无法读取制盘记录。请保持管理员 Key 连接，点刷新重试。</p> :
      !loading && !visible.length ? <p className="hint">{query || status ? "没有符合条件的制盘记录，试试其他关键词或状态。" : "还没有制盘记录。"}</p> :
        visible.slice((page - 1) * pageSize, page * pageSize).map(row => <FactoryRecord row={row} key={row.serial} />)}
    {!error && <Pagination page={page} size={pageSize} total={visible.length} onChange={setPage} />}
  </div>;
}
