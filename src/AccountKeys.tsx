import { useEffect, useState } from "react";
import { Check, Copy, Usb } from "lucide-react";
import type { api } from "./oneApi";
import { accountScope, formatOneNumber, type KeySummary, type OneAccount } from "./oneNumber";
import { SettingsDialog } from "./SettingsControls";

type Account = OneAccount & {
  role?: string;
  access?: { kind: string; workspaceId: string; personalKeySession?: boolean };
};
type PersonalKey = KeySummary & { current: boolean };

export function AccountKeys({ user, request }: { user: Account; request: typeof api }) {
  const number = formatOneNumber(user.oneNumber);
  if (!number || (user.access && user.access.kind !== "personal")) return null;
  const workspaceId = user.access?.workspaceId ?? user.defaultWorkspaceId;
  const canViewKeys = Boolean(user.id && workspaceId) && user.access?.personalKeySession === true;
  return <IdentityPanel key={accountScope(user, workspaceId)} number={number} allowLink={user.role === "user"} request={canViewKeys ? request : undefined} />;
}

function IdentityPanel({ number, request, allowLink }: { number: string; request?: typeof api; allowLink: boolean }) {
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
      </div>
      {copy === "failed" && <p role="status">无法自动复制，请选中上方 ONE 号手动复制。</p>}
    </section>
    {open && request && <SettingsDialog title="我的 ONE Key" eyebrow={number} onClose={() => setOpen(false)}>
      <PersonalKeys request={request} />
      {allowLink && <LinkWechat request={request} />}
    </SettingsDialog>}
  </>;
}

function PersonalKeys({ request }: { request: typeof api }) {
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
  return <PersonalKeyList devices={devices} />;
}

const day = (date: string) => new Date(date).toLocaleDateString("zh-CN");
export function PersonalKeyList({ devices }: { devices: PersonalKey[] }) {
  if (!devices.length) return <p className="settings-empty">尚未绑定 ONE Key</p>;
  return <ul className="personal-key-list">{devices.map(device => <li key={device.id}>
    <div><strong>{device.serialNumber}</strong><span>{device.status === "revoked" ? "已挂失" : device.current ? "当前设备" : "正常"}</span></div>
    <small>绑定于 {day(device.createdAt)} · {device.revokedAt ? `挂失于 ${day(device.revokedAt)}` : device.lastUsedAt ? `最近使用 ${day(device.lastUsedAt)}` : "尚未使用"}</small>
  </li>)}</ul>;
}

function LinkWechat({request}:{request:typeof api}) {
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  async function begin(){
    if(busy)return;
    setBusy(true);
    try {
      const next=await request<{status:string;scene?:string;displayCode?:string}>(
        "/api/one-key/activation/link/start",{method:"POST",body:"{}"});
      if(next.status==="active")setMessage("此账号已绑定微信，可用同一微信激活新设备。");
      else if(next.scene && next.displayCode)window.location.assign("/activate#"+next.scene+"."+next.displayCode);
    }catch{setMessage("无法开始绑定，请确认当前 ONE Key 已连接后重试。");}
    finally{setBusy(false);}
  }
  return <section className="account-panel account-span-full">
    <p className="hint" role="status">{message||"已有 ONE 账号？先在这里绑定自己的微信，再激活新设备，就能沿用当前账号。"}</p>
    <div className="one-identity-strip"><button type="button" onClick={begin} disabled={busy}>{busy?"正在核对设备…":"绑定微信"}</button></div>
  </section>;
}
