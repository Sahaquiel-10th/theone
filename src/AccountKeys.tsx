import {MySales} from './SalesDesk';
import { useEffect, useRef, useState } from "react";
import { Check, Copy, QrCode, Usb } from "lucide-react";
import type { api } from "./oneApi";
import { accountScope, formatOneNumber, type KeySummary, type OneAccount } from "./oneNumber";
import { SettingsDialog } from "./SettingsControls";

type Account = OneAccount & {
  role?: string;
  access?: { kind: string; workspaceId: string; personalKeySession?: boolean; wechatLinked?: boolean };
};
type PersonalKey = KeySummary & { current: boolean; accessScope?: "personal" };

export function AccountKeys({ user, request }: { user: Account; request: typeof api }) {
  const number = formatOneNumber(user.oneNumber);
  if (!number || (user.access && user.access.kind !== "personal")) return null;
  const workspaceId = user.access?.workspaceId ?? user.defaultWorkspaceId;
  const canViewKeys = Boolean(user.id && workspaceId) && user.access?.personalKeySession === true;
  return <IdentityPanel key={accountScope(user, workspaceId)} number={number} user={user} request={canViewKeys ? request : undefined} />;
}

function IdentityPanel({ number, request, user }: { number: string; request?: typeof api; user: Account }) {
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (copy !== "copied") return;
    const timer = window.setTimeout(() => setCopy("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [copy]);
  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(number);
      setCopy("copied");
    } catch { setCopy("failed"); }
  }
  return <>
    <section className="account-panel account-span-full">
      <div className="one-identity-strip">
        <div><p className="hint">我的 ONE 号</p><strong>{number}</strong></div>
        <button type="button" onClick={copyNumber} aria-label="复制 ONE 号">
          {copy === "copied" ? <Check size={15} /> : <Copy size={15} />}
          <span aria-live="polite">{copy === "copied" ? "已复制" : "复制"}</span>
        </button>
        {request && <button type="button" onClick={() => setOpen(true)}><Usb size={16} />我的 ONE Key</button>}
        {request && user.access?.wechatLinked && <MySales api={request}/>}
      </div>
      {copy === "failed" && <p role="status">无法自动复制，请选中上方 ONE 号手动复制。</p>}
    </section>
    {open && request && <SettingsDialog title="我的 ONE Key" eyebrow={number} onClose={() => setOpen(false)}>
      <WechatBinding user={user} request={request} />
      <PersonalKeys request={request} showScope={user.role === "admin"} />
    </SettingsDialog>}
  </>;
}

function PersonalKeys({ request, showScope }: { request: typeof api; showScope: boolean }) {
  const [devices, setDevices] = useState<PersonalKey[] | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setDevices(undefined);
    request<{ devices: PersonalKey[] }>("/api/me/one-keys", { signal })
      .then(data => { if (!signal.aborted) setDevices(Array.isArray(data.devices) ? data.devices : null); })
      .catch(() => { if (!signal.aborted) setDevices(null); });
    return () => controller.abort();
  }, [request, attempt]);
  if (devices === undefined) return <p className="settings-empty" role="status">正在查询设备…</p>;
  if (devices === null) return <p className="settings-empty" role="alert">设备列表加载失败。<button type="button" onClick={() => setAttempt(n => n + 1)}>重试</button></p>;
  return <PersonalKeyList devices={devices} showScope={showScope} />;
}

const day = (date: string) => new Date(date).toLocaleDateString("zh-CN");
export function PersonalKeyList({ devices, showScope = false }: { devices: PersonalKey[]; showScope?: boolean }) {
  if (!devices.length) return <p className="settings-empty">尚未绑定 ONE Key</p>;
  return <ul className="personal-key-list">{devices.map(device => <li key={device.id}>
    <div><strong>{device.serialNumber}</strong><span>{device.status === "revoked" ? "已挂失" : device.current ? "当前设备" : "正常"}</span></div>
    <small>{showScope && device.accessScope === "personal" && "仅限个人空间 · "}绑定于 {day(device.createdAt)} · {device.revokedAt ? `挂失于 ${day(device.revokedAt)}` : device.lastUsedAt ? `最近使用 ${day(device.lastUsedAt)}` : "尚未使用"}</small>
  </li>)}</ul>;
}

export function WechatBinding({ user, request }: { user: Account; request: typeof api }) {
  const [state, setState] = useState<"idle" | "loading" | "active" | "failed">("idle");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const { access, role } = user;
  if ((role !== "user" && role !== "admin") || !user.enabled || !user.id ||
      access?.kind !== "personal" || access.personalKeySession !== true ||
      !access.workspaceId || access.workspaceId !== user.defaultWorkspaceId) return null;

  const linked = access.wechatLinked === true || state === "active";
  async function begin() {
    if (linked || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setState("loading");
    try {
      const next = await request<{ status: string; scene?: string; displayCode?: string }>(
        "/api/one-key/activation/link/start", { method: "POST", body: "{}", signal: controller.signal });
      if (controller.signal.aborted) return;
      if (next.status === "active") setState("active");
      else if (next.status === "pending" && /^[A-Za-z0-9_-]{24}$/.test(next.scene ?? "") && /^\d{4}$/.test(next.displayCode ?? "")) {
        window.location.assign(`/activate#${next.scene}.${next.displayCode}`);
      } else setState("failed");
    } catch {
      if (!controller.signal.aborted) setState("failed");
    } finally {
      pending.current = null;
    }
  }
  return <section className="account-panel account-span-full">
    <div className="one-identity-strip">
      <div role="status"><h3>{linked ? "微信已绑定" : "沿用当前 ONE 号"}</h3></div>
      {!linked && <button type="button" onClick={begin} disabled={state === "loading"}>
        <QrCode size={16} />{state === "loading" ? "正在核对设备…" : "绑定微信"}
      </button>}
    </div>
    <p className="settings-muted">
      {linked ? "用同一微信激活新设备，即可沿用个人空间。" : "绑定后，用同一微信激活新设备即可沿用个人空间。"}
      {role === "admin" && "进入管理后台仍需原管理员 Key。"}
    </p>
    {!linked && state === "failed" && <p role="alert">无法开始绑定，请确认当前 ONE Key 已连接后重试。</p>}
  </section>;
}
