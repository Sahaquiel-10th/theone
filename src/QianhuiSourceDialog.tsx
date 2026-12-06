import { useEffect, useRef, useState } from 'react';
import { Database, Search, X } from 'lucide-react';
import { errorText, qianhuiBase, type QianhuiSource, type WorkspaceApi } from './QianhuiTypes';

type Props = {
  api: WorkspaceApi;
  source: QianhuiSource | null;
  isAdmin: boolean;
  onSource: (source: QianhuiSource) => void;
  onClose: () => void;
};

export function QianhuiSourceDialog({ api, source, isAdmin, onSource, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const [library, setLibrary] = useState(source?.libraryId || '');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<{title: string; content: string}[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [change, setChange] = useState(!source?.ready);
  useEffect(() => {
    mounted.current = true;
    const element = dialog.current;
    element?.showModal();
    return () => { mounted.current = false; element?.close(); };
  }, []);

  async function interact(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (problem) { if (mounted.current) setError(errorText(problem)); }
    finally { if (mounted.current) setBusy(false); }
  }

  async function bind() {
    const result = await api<QianhuiSource>(qianhuiBase + '/source', { method: 'PUT', body: JSON.stringify({libraryId: library}) });
    if (!mounted.current) return;
    onSource(result);
    setHits(null);
    setChange(false);
  }

  async function test() {
    setHits(null);
    const result = await api<{items: {title: string; content: string}[]}>(qianhuiBase + '/source/test', {method: 'POST', body: JSON.stringify({query: query.trim()})});
    if (mounted.current) setHits(result.items);
  }

  return <dialog ref={dialog} className="qh-dialog" aria-labelledby="qh-source-title" onCancel={onClose}>
    <div className="qh-row qh-top">
      <h2 id="qh-source-title"><Database aria-hidden="true" size={20}/>素材库</h2>
      <button type="button" className="qh-icon" aria-label="关闭素材库" onClick={onClose}><X size={18}/></button>
    </div>
    <p className="qh-source-name">{source?.fileName || source?.libraryName || source?.message || '正在读取素材库…'}</p>
    {isAdmin && source?.canConfigure && <div className="qh-binding">
      {change ? <form onSubmit={event => {event.preventDefault(); if (library && !busy) void interact(bind);}}>
        <label className="qh-label">在哪个 ima 知识库查找千汇素材？
          <select value={library} disabled={busy} onChange={event => {setLibrary(event.target.value); setError('');}}>
            <option value="">请选择</option>
            {source.libraries.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {!source.libraries.length && <p className="qh-muted">请在 ONE 的知识连接中连接 ima，勾选存放《千汇朋友圈人设素材库》的知识库，再回到工作台。</p>}
        <div className="qh-row">
          <button type="submit" className="qh-button" disabled={!library || busy}>查找并使用千汇素材</button>
          {source.ready && <button type="button" className="qh-link" onClick={() => setChange(false)}>取消</button>}
        </div>
      </form> : <button type="button" className="qh-link" disabled={busy} onClick={() => setChange(true)}>重新选择来源</button>}
    </div>}
    {source?.ready && !change && <form className="qh-source-test" onSubmit={event => {event.preventDefault(); if(query.trim() && !busy) void interact(test);}}>
      <label className="qh-label">试搜素材
        <input value={query} autoComplete="off" maxLength={300} placeholder="输入你想找的案例或关键词" disabled={busy} onChange={event => {setQuery(event.target.value); setHits(null); setError('');}}/>
      </label>
      <button className="qh-button qh-primary" type="submit" disabled={busy || !query.trim()}><Search size={16}/>{busy ? '正在处理…' : '开始试搜'}</button>
    </form>}
    {error && <p className="qh-error" role="alert">{error}</p>}
    {hits && <div className="qh-hits" role="status">
      {hits.length ? <><h3>找到 {hits.length} 条素材</h3>{hits.map((hit,index) => <article key={index}><strong>{hit.title}</strong><p>{hit.content}</p></article>)}</> : <p>这个问题没有找到素材，可以换个关键词试搜。</p>}
    </div>}
  </dialog>;
}
