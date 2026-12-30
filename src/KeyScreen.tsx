import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { OneEye } from './OneEye';
import { KEY_LOST_EVENT, SESSION_EVENT } from './oneApi';
import { trackKey, type KeyShield } from './keyPresence';
import './key-screen.css';

const messages = {
  checking: ['正在确认 ONE KEY', ''],
  missing: ['正在重新连接 ONE Key', '请保持原来的 ONE Key 插在这台电脑上。连接恢复后会自动继续，无需重启。'],
  offline: ['正在重新连接 ONE', '暂时无法确认 ONE KEY，请保持插盘并检查网络。连接恢复后自动继续。'],
  updating: ['正在等待新版 ONE 连接', '请保持 ONE KEY 插在这台电脑上。安装完成后若未恢复，请重新双击盘里的 ONE。'],
  upgrade: ['请更新 ONE KEY 启动器', '请联系管理员更新启动器，再双击盘里的 ONE。']
};

type Inputs = Parameters<typeof trackKey>[0];
export function KeyScreen({owner, request, handoff}: Pick<Inputs, 'owner' | 'request'> & {handoff: {pending?: unknown}}) {
  const [shield, display] = useState<KeyShield>(null);
  useLayoutEffect(() => {
    const tracker = trackKey({
      owner, request, display, updating: () => !!handoff.pending,
      changed: () => window.dispatchEvent(new Event(SESSION_EVENT)),
      hidden: () => document.hidden, online: () => navigator.onLine
    });
    document.addEventListener('visibilitychange', tracker.resume);
    window.addEventListener(KEY_LOST_EVENT, tracker.missing);
    window.addEventListener('online', tracker.resume);
    window.addEventListener('offline', tracker.resume);
    window.addEventListener('one-runtime-reconnected', tracker.resume);
    tracker.resume();
    return () => {
      tracker.dispose();
      document.removeEventListener('visibilitychange', tracker.resume);
      window.removeEventListener(KEY_LOST_EVENT, tracker.missing);
      window.removeEventListener('online', tracker.resume);
      window.removeEventListener('offline', tracker.resume);
      window.removeEventListener('one-runtime-reconnected', tracker.resume);
    };
  }, [owner, request, handoff]);
  return shield ? <KeyCurtain reason={shield}/> : null;
}

export function KeyCurtain({reason}: {reason: NonNullable<KeyShield>}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [slow,setSlow]=useState(false);
  useEffect(()=>{
    setSlow(false);
    if(reason!=='missing')return;
    const timer=setTimeout(()=>setSlow(true),20_000);
    return ()=>clearTimeout(timer);
  },[reason]);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    // A confirmation opened by a late async result must stay UNDER the lock.
    // Keep it mounted so the user can review it after the same Key returns.
    const observer = new MutationObserver(changes => {
      if (changes.some(change => change.target !== node && change.target instanceof HTMLDialogElement && change.target.open)) {
        node.close();
        node.showModal();
      }
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    // showModal isolates portals and existing dialogs. Also suppress shortcuts
    // registered on document/window and gestures that would drop files.
    const block = (event: Event) => {
      event.stopImmediatePropagation();
      if (event.cancelable) event.preventDefault();
    };
    const blocked = ['keydown','keyup','beforeinput','paste','cut','copy','drop','dragover','submit','click','contextmenu','wheel','touchmove'];
    for (const type of blocked) window.addEventListener(type, block, {capture: true, passive: false});
    return () => {
      observer.disconnect();
      for (const type of blocked) window.removeEventListener(type, block, true);
      node.close();
    };
  }, []);
  const [title, hint] = messages[reason];
  return <dialog ref={dialog} aria-modal="true" aria-labelledby="key-shield-title" className="one-key-shield" onCancel={event => event.preventDefault()}>
    <div role="status" aria-live="polite">
      <OneEye size="hero" mood={reason === 'missing' ? 'attentive' : 'thinking'} decorative />
      <h1 id="key-shield-title">{title}</h1>
      {hint && <p>{hint}</p>}
      {reason==='missing'&&slow&&<p>请检查网络和 U 盘。如果启动器已退出，请双击盘里的 ONE。</p>}
    </div>
  </dialog>;
}
