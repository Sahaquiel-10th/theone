import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, FilePenLine, Trash2 } from 'lucide-react';
import { MessageMarkdown } from './MessageMarkdown';
import { errorText, formats, qianhuiBase, type GenerateInput, type QianhuiKind, type QianhuiWork, type WorkspaceApi } from './QianhuiTypes';

type Props = {
  api: WorkspaceApi;
  work: QianhuiWork;
  blocked: boolean;
  onEditing: (editing: boolean) => void;
  onBack: () => void;
  onSave: (work: QianhuiWork) => void;
  onDelete: (id: string) => void;
  onGenerate: (input: GenerateInput) => void;
  onUseTopic: (kind: QianhuiKind, topic: string) => void;
};
export function QianhuiWorkPage({ api, work, blocked, onEditing, onBack, onSave, onDelete, onGenerate, onUseTopic }: Props) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [title, setTitle] = useState(work.title);
  const [content, setContent] = useState(work.content);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [topicIndex, setTopicIndex] = useState<number|null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const originals = work.kind === 'topics' ? work.originalTopics : undefined;
  const cards = showOriginal ? originals : work.topics;
  const path = qianhuiBase + '/works/' + encodeURIComponent(work.id);

  async function editWork() {
    setBusy(true); setError('');
    try {
      const result = await api<{work: QianhuiWork}>(path, {method: 'PATCH', body: JSON.stringify({title: title.trim(), content: content.trim(), expectedUpdatedAt: work.updatedAt})});
      onSave(result.work); setEditing(false); onEditing(false); setShowOriginal(false); setTopicIndex(null); setCopied(false);
    } catch (problem) { setError(errorText(problem)); }
    finally { setBusy(false); }
  }

  async function removeWork() {
    setBusy(true); setError('');
    try { await api(path, {method: 'DELETE'}); onDelete(work.id); }
    catch (problem) { setError(errorText(problem)); }
    finally { setBusy(false); }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(work.content); setCopied(true); setError(''); }
    catch { setError('未能复制，请选中正文复制。'); }
  }

  return <section className="qh-sheet qh-document">
    <button type="button" className="qh-link" disabled={busy || editing} onClick={onBack}><ArrowLeft size={15}/>返回作品列表</button>
    {editing ? <form onSubmit={event => {event.preventDefault(); if (!busy && title.trim() && content.trim()) void editWork();}}>
      <label className="qh-label">作品标题<input value={title} maxLength={160} disabled={busy} onChange={e => setTitle(e.target.value)}/></label>
      {work.kind === 'topics' && (work.topics || originals) && <p role="status" className="qh-edit-hint">
        {originals ? '这里修改的是正文。原版选题卡会保留，仍能用来创作。' : content.trim() === work.content
          ? '只改标题会保留选题卡。修改正文后，仍能查看和使用原版选题卡。'
          : '保存后会显示修改过的正文。原版选题卡会单独保留，内容不会随正文改变。'}
      </p>}
      <label className="qh-label">正文<textarea rows={15} value={content} maxLength={20000} disabled={busy} onChange={e => setContent(e.target.value)}/></label>
      <div className="qh-row"><button className="qh-button qh-primary" disabled={busy || !title.trim() || !content.trim()}>保存修改</button><button type="button" className="qh-button" disabled={busy} onClick={() => {setEditing(false); onEditing(false); setError('');}}>取消</button></div>
    </form> : <>
      <div className="qh-document-head"><div><span className="qh-muted">{formats[work.kind].label} · 已保存</span><h2>{work.title}</h2></div>
        {!showOriginal && <div className="qh-row">
          <button type="button" className="qh-button" onClick={() => void copy()}>{copied ? <Check size={15}/> : <Copy size={15}/>} {copied ? '已复制' : '复制'}</button>
          <button type="button" className="qh-button" disabled={busy || blocked} onClick={() => {setTitle(work.title);setContent(work.content);setEditing(true);onEditing(true);setDeleting(false);setError('');}}><FilePenLine size={15}/>编辑</button>
          <button type="button" className="qh-icon" aria-label="删除这份作品" disabled={busy || blocked} onClick={() => setDeleting(true)}><Trash2 size={16}/></button>
        </div>}
      </div>
      {deleting && <div className="qh-delete" role="group" aria-label="确认删除"><p>删除这份作品{originals ? '和原版选题卡' : ''}？删除后无法恢复。</p><div className="qh-row"><button type="button" className="qh-button" disabled={busy} onClick={() => setDeleting(false)}>保留</button><button type="button" className="qh-button qh-danger" disabled={busy} onClick={() => void removeWork()}>确认删除</button></div></div>}
      {work.sourceNotice && <p className="qh-status" role="status">{work.sourceNotice}</p>}
      {originals?.length ? <div className="qh-versions">
        <div className="qh-row" role="group" aria-label="切换作品内容">
          {[false,true].map(original=><button type="button" key={String(original)} className="qh-choice" aria-pressed={showOriginal===original}
            disabled={busy} onClick={()=>{setShowOriginal(original);setTopicIndex(null);setDeleting(false);setError('');}}>
            {original ? '原版选题卡 · '+originals.length : '修改后的正文'}
          </button>)}
        </div>
        <p className="qh-muted" role="status">{showOriginal ? '这些选题来自修改前的原稿。用它创作不会改动正文。' : '已保留原版选题卡，可以随时切回去用。'}</p>
      </div> : null}
      {work.kind === 'topics' && cards?.length ? <div className="qh-suggestions">{cards.map((topic, i) => <article key={i}>
        <h3>{topic.title}</h3><p>{topic.angle}</p>{topic.hook && <blockquote>{topic.hook}</blockquote>}
        {topicIndex === i ? <div className="qh-row">{(['speech','article','moments'] as const).map(kind => <button className="qh-button" disabled={blocked} key={kind} type="button" onClick={() => onUseTopic(kind, [topic.title,topic.angle,topic.hook].filter(Boolean).join('\n').slice(0,2000))}>{formats[kind].label}</button>)}</div> :
          <button type="button" className="qh-link" disabled={blocked} onClick={() => setTopicIndex(i)}>用这个选题<ArrowRight size={14}/></button>}
      </article>)}</div> : <div className="qh-prose"><MessageMarkdown allowImages={false}>{work.content}</MessageMarkdown></div>}
      {work.kind !== 'topics' && <div className="qh-row qh-revisions" aria-label="快捷改稿">{([['shorten','更简短'],['opening','换个开头'],['colloquial','更口语化']] as const).map(([revision, label]) =>
        <button key={revision} type="button" disabled={busy || blocked} className="qh-button" onClick={() => onGenerate({kind: work.kind, parentId: work.id, revision, topic: work.topic})}>{label}</button>)}</div>}
      {work.sourceTitles.length > 0 && <details className="qh-references"><summary>参考素材 · {work.sourceTitles.length}</summary><ul>{work.sourceTitles.map((name,i) => <li key={i}>{name}</li>)}</ul></details>}
    </>}
    {error && <p role="alert" className="qh-error">{error}</p>}
  </section>;
}
