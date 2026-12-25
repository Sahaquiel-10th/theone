import { useEffect, useRef, useState } from 'react';
import { currentApiIdentity } from './oneApi';
import { errorText, qianhuiBase, qianhuiKinds, type GenerateInput, type QianhuiWork, type WorkspaceApi } from './QianhuiTypes';

type Pending = { requestKey: string; input: GenerateInput };
type Receipt = {
  status: 'completed' | 'running' | 'failed' | 'uncertain' | 'missing' | 'deleted';
  work?: QianhuiWork;
  message?: string;
};

function readPending(key: string): Pending | null {
  try {
    const record = JSON.parse(sessionStorage.getItem(key) || 'null') as Pending | null;
    return record && typeof record.requestKey === 'string' && /^[a-zA-Z0-9_-]{16,100}$/.test(record.requestKey)
      && qianhuiKinds.includes(record.input?.kind) && typeof record.input.topic === 'string' ? record : null;
  } catch { return null; }
}

export function useQianhuiGeneration(api: WorkspaceApi, onWork: (work: QianhuiWork) => void) {
  const [key] = useState(() => {
    const { userId, workspaceId } = currentApiIdentity();
    return 'one:qianhui:pending:' + JSON.stringify([workspaceId, userId]);
  });
  const [pending, setPending] = useState<Pending | null>(() => readPending(key));
  const [deferred, setDeferred] = useState<Pending[]>(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem(key + ':deferred') || '[]');
      return Array.isArray(value) ? value.filter(item => typeof item?.requestKey === 'string' && qianhuiKinds.includes(item.input?.kind) && typeof item.input.topic === 'string') : [];
    } catch { return []; }
  });
  function saveDeferred(value: Pending[]) {
    setDeferred(value);
    try { sessionStorage.setItem(key + ':deferred', JSON.stringify(value)); } catch {}
  }
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  function remember(value: Pending | null) {
    setPending(value);
    try { if (value) sessionStorage.setItem(key, JSON.stringify(value)); else sessionStorage.removeItem(key); }
    catch { /* The current page retains the original request in memory. */ }
  }

  function completed(work: QianhuiWork) {
    remember(null);
    setError('');
    setReceipt(null);
    onWork(work);
  }

  async function readReceipt(original: Pending) {
    const result = await api<Receipt>(qianhuiBase + '/requests/' + encodeURIComponent(original.requestKey));
    if (!live.current) return;
    if (result.status === 'completed' && result.work) completed(result.work);
    else if (result.status === 'deleted') {
      remember(null);
      setError('这份作品已删除。');
      setReceipt(null);
    } else setReceipt(result);
  }

  async function run(input: GenerateInput, retry = false) {
    if (locked.current || pending && !retry) return;
    const reuse = pending && retry && receipt?.status === 'missing';
    const original = reuse ? pending : { requestKey: crypto.randomUUID(),
      input: retry && pending && receipt?.status==='failed' ? {...input,retryOf:pending.requestKey} : input };
    locked.current = true;
    setBusy(true);
    setError('');
    setReceipt(null);
    remember(original);
    try {
      const { work } = await api<{work: QianhuiWork}>(qianhuiBase + '/generate', {
        method: 'POST',
        body: JSON.stringify({ requestKey: original.requestKey, ...original.input })
      });
      if (live.current) completed(work);
    } catch (problem) {
      if (!live.current) return;
      setError(errorText(problem));
      try { await readReceipt(original); }
      catch { /* Keep the original request available for read-only recovery. */ }
    } finally {
      locked.current = false;
      if (live.current) setBusy(false);
    }
  }

  async function check() {
    if (locked.current || !pending) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try { await readReceipt(pending); }
    catch (problem) { if (live.current) setError(errorText(problem)); }
    finally { locked.current = false; if (live.current) setBusy(false); }
  }

  function defer() {
    if (locked.current || !pending || receipt?.status !== 'uncertain') return;
    saveDeferred([...deferred.filter(entry => entry.requestKey !== pending.requestKey), pending]);
    remember(null); setError(''); setReceipt(null);
  }
  async function reopen(entry: Pending) {
    if (locked.current || pending) return;
    locked.current = true;
    remember(entry);
    saveDeferred(deferred.filter(item => item.requestKey !== entry.requestKey));
    setBusy(true); setError(''); setReceipt(null);
    try { await readReceipt(entry); }
    catch (problem) { if (live.current) setError(errorText(problem)); }
    finally { locked.current = false; if (live.current) setBusy(false); }
  }
  function dismiss() {
    if (!locked.current && (receipt?.status === 'failed' || receipt?.status === 'missing')) {
      remember(null);
      setError('');
      setReceipt(null);
    }
  }
  return { pending, busy, receipt, error, run, check, dismiss, deferred, reopen, defer };
}
