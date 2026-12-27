import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { ApiError, KEY_LOST_EVENT, SESSION_EVENT, type api } from "./oneApi";
import { SettingsDialog } from "./SettingsControls";
import { deadline, time } from "./FactoryAdmin";

export type ReissueTarget = {
  serial: string; owner: string; stage?: "pending" | "reserved"; expectedRevision: number;
};
type Receipt = { code: string; serial: string; expiresAt: string };

export function validReissue(result: Receipt | undefined, serial: string, now: number) {
  return result?.serial === serial && typeof result.code === "string" && /^ONE-R(?:-[A-F0-9]{4}){8}$/.test(result.code)
    && typeof result.expiresAt === "string" && Date.parse(result.expiresAt) > now;
}

export function reissueFeedback(err: unknown) {
  if (err instanceof ApiError) {
    if (err.status === 409) return "返工记录有变化。请刷新核对原盘的最新状态。";
    if (err.status === 401 || err.status === 403) return "请使用原制盘管理员的 Key 登录并核对设备归属。";
    if (err.status === 429) return "操作过于频繁，请稍后刷新设备列表。";
  }
  return "生成结果未确认。请先刷新核对，若已进入返工流程且未保存返工码，可展开原设备重新生成。";
}

export function ReissueDialog({ target, request, close }: {
  target: ReissueTarget; request: typeof api; close: (notice?: string) => void;
}) {
  const { serial, stage, owner, expectedRevision } = target;
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt>();
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const clear = () => { controller.abort(); close(); };
    for (const event of [SESSION_EVENT, KEY_LOST_EVENT, "pagehide"]) {
      window.addEventListener(event, clear, { signal: controller.signal });
    }
    return () => controller.abort();
  }, []);

  async function issue() {
    const signal = lifetime.current?.signal;
    if (!checked || busy || receipt || !signal || signal.aborted) return;
    setBusy(true);
    try {
      const result = await request<Receipt>("/api/factory/reissue/create", {
        method: "POST", headers: { "X-ONE-Factory-Confirm": "yes" },
        body: JSON.stringify({ serial, expectedRevision }), cache: "no-store", signal: deadline(signal)
      });
      if (signal.aborted) return;
      if (!validReissue(result, serial, Date.now())) throw new Error();
      setReceipt(result);
    } catch (err) {
      if (!signal.aborted) close(serial + " · " + reissueFeedback(err));
    } finally { if (!signal.aborted) setBusy(false); }
  }

  async function copy() {
    if (!receipt || lifetime.current?.signal.aborted) return;
    try {
      await navigator.clipboard.writeText(receipt.code);
      setCopied(true);
      setMessage("已复制，请在原制盘电脑上使用。");
    } catch { setMessage("未能自动复制，请选中上面的返工码手动复制。"); }
  }

  function done() {
    close(serial + (stage ? " 已重新生成返工码。" : " 已挂失。") +
      "请在原制盘电脑上使用返工码。复检前丢码可在原记录重新生成，复检后可在设备管理用原号查新号。");
  }

  return <SettingsDialog title={receipt ? "返工码已生成" : stage ? "重新生成返工码？" : "挂失并生成返工码？"}
    className="factory-dialog" onClose={() => {
      if (busy) return;
      if (!receipt) close();
      else if (copied) done();
      else setMessage("关闭后无法再次查看。请先复制，或手动保存后点「已保存，关闭」。");
    }}>
    <div className="factory-dialog-content">
      <div><strong>原设备 {serial}</strong><p>{owner}</p></div>
      {receipt ? <>
        <p>原 Key 已挂失。返工码仅限这只盘和原制盘电脑使用，有效至 {time(receipt.expiresAt)}。</p>
        <code translate="no" className="factory-secret">{receipt.code}</code>
        <p role="status">{message || "仅显示这一次。请复制到新版 ONE 制作器，勿转发给供应商。"}</p>
        {stage === "reserved" && <p>新设备已领号，请继续复检，无需再次格式化。</p>}
        <div className="factory-actions">
          <button type="button" className="secondary" onClick={done}>已保存，关闭</button>
          <button type="button" className="primary" onClick={copy}>
            {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "再次复制" : "复制返工码"}
          </button>
        </div>
      </> : <>
        {stage ? <>
          <p>原返工码将立即失效。新码沿用同一只盘的返工进度，不重复计数。</p>
          {stage === "reserved" && <p>新设备已领号，请用新码继续复检，不要再次格式化。</p>}
        </> : <p>确认后这把 Key 会立即挂失，旧凭证永久失效。制作器会另行确认清盘。</p>}
        <p>复检通过后解除原绑定，新编号按新货入库，等待买家扫码激活。原账号、历史记录和已发会员保留，同一账号不重复获赠。</p>
        <p>返工码只显示一次，24 小时内仅限原制盘电脑和原盘使用。</p>
        <label className="reissue-ack">
          <input type="checkbox" checked={checked} disabled={busy} onChange={e => setChecked(e.target.checked)} />
          我已核对编号，确认是本人持有的未售测试盘
        </label>
        <div className="factory-actions">
          <button type="button" data-dialog-focus className="secondary" disabled={busy} onClick={() => close()}>取消</button>
          <button type="button" className="danger" disabled={busy || !checked} onClick={issue}>
            {busy ? "正在生成…" : stage ? "确认重新生成" : "确认挂失并生成"}
          </button>
        </div>
      </>}
    </div>
  </SettingsDialog>;
}
