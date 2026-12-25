import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpenText, Database, Files, Lightbulb, LoaderCircle, MessagesSquare, Mic, PenLine, RefreshCw } from 'lucide-react';
import { QianhuiSourceDialog } from './QianhuiSourceDialog';
import { QianhuiWorkPage } from './QianhuiWorkPage';
import { useQianhuiGeneration } from './QianhuiGeneration';
import { noteIntent } from './qianhuiNotes';
import { errorText, formats, qianhuiBase, qianhuiKinds, type GenerateInput, type QianhuiKind, type QianhuiSource, type QianhuiWork, type WorkspaceApi } from './QianhuiTypes';
import './QianhuiWorkspace.css';

const icons = { topics: Lightbulb, speech: Mic, article: BookOpenText, moments: MessagesSquare };
type Draft = { topic: string; option: string; useNotes?:boolean };
const initialDrafts = () => Object.fromEntries(qianhuiKinds.map(key => [key,{topic: '', option: formats[key].options[0]}])) as Record<QianhuiKind,Draft>;

export function QianhuiWorkspace({api, isAdmin, active = true}: {api: WorkspaceApi; isAdmin: boolean; active?: boolean}) {
  const [kind, setKind] = useState<QianhuiKind>('topics');
  const [drafts, setDrafts] = useState(initialDrafts);
  const [count, setCount] = useState(5);
  const [page, setPage] = useState<'compose'|'works'|'work'>('compose');
  const [work, setWork] = useState<QianhuiWork|null>(null);
  const [works, setWorks] = useState<QianhuiWork[]>([]);
  const [loading, setLoading] = useState(false);
  const [worksError, setWorksError] = useState('');
  const [worksVersion, setWorksVersion] = useState(0);
  const [edited, setEdited] = useState(false);
  const [source, setSource] = useState<QianhuiSource|null>(null);
  const [sourceError, setSourceError] = useState('');
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceVersion, setSourceVersion] = useState(0);
  const [chooseTopic, setChooseTopic] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const pageTop = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!active) { setSourceOpen(false); return; }
    let live = true;
    setSourceError('');
    api<QianhuiSource>(qianhuiBase + '/source').then(result => {
      if(live) setSource(result);
    }).catch(problem => { if(live) {setSource(null); setSourceError(errorText(problem));} });
    return () => { live = false; };
  }, [active, api, sourceVersion]);

  useEffect(() => {
    if (!active || page !== 'works' && !chooseTopic) return;
    let live = true;
    setLoading(true); setWorksError('');
    api<{works: QianhuiWork[]}>(qianhuiBase + '/works').then(result => {if(live) setWorks(result.works);})
      .catch(problem => {if(live) setWorksError(errorText(problem));})
      .finally(() => {if(live) setLoading(false);});
    return () => {live = false;};
  }, [active, api, page, chooseTopic, worksVersion]);

  const showWork = useCallback((value: QianhuiWork) => {
    setWork(value); setPage('work'); setNotice(''); setChooseTopic(false); setEdited(false);
  }, []);
  const generation = useQianhuiGeneration(api, showWork);
  const receiptMessage = generation.receipt?.message;
  const repeatsReceipt = receiptMessage && generation.error.startsWith(receiptMessage);

  function navigate(target: 'compose'|'works') {
    if (edited && !window.confirm('放弃当前未保存的修改？')) return;
    setPage(target); setChooseTopic(false); setNotice(''); setEdited(false);
  }
  function updateDraft(update: Partial<Draft>) {
    setDrafts(current => ({...current, [kind]: {...current[kind], ...update}}));
  }
  function updateTopic(topic:string) {
    const intent=noteIntent(topic);
    // A direct writing request can start in the default topic tab. Preserve any
    // existing draft in the target format, and never replace a manual style.
    if (kind==='topics' && intent.requested && intent.moments && !drafts.moments.topic.trim()) {
      setDrafts(current => ({...current,topics:{...current.topics,topic:'',useNotes:undefined},
        moments:{...current.moments,topic,useNotes:current.topics.useNotes}}));
      selectKind('moments');
    } else updateDraft({topic,...(!topic.trim()?{useNotes:undefined}:{})});
  }
  function selectKind(value: QianhuiKind) {
    setKind(value); setChooseTopic(false); setNotice('');
  }
  function useTopic(value: QianhuiKind, topic: string) {
    selectKind(value); setDrafts(current => ({...current,[value]: {...current[value],topic,useNotes:false}}));
    setPage('compose');
    requestAnimationFrame(() => field.current?.focus());
  }
  const { action, options, optionLabel, placeholder } = formats[kind];
  const draft = drafts[kind];
  const intent = noteIntent(draft.topic);
  const useNotes = !intent.declined && (draft.useNotes ?? (draft.option!=='润色改稿' && intent.requested));
  const blocked = generation.busy || !!generation.pending;
  const needsDay = intent.ambiguous || intent.recordingsOnly && !intent.date;
  const canGenerate = !blocked && (useNotes ? !!draft.topic.trim() && !needsDay : !!source?.ready && (kind === 'topics' || !!draft.topic.trim()));
  const storedTopics = works.filter(item => item.kind === 'topics' && (item.topics ?? item.originalTopics)?.length);

  function generate() {
    if (!canGenerate) return;
    const input: GenerateInput = {kind, topic: draft.topic.trim(),useNotes};
    if (kind === 'speech') input.length = draft.option;
    else input.style = draft.option;
    if (input.kind === 'topics') input.count = count;
    void generation.run(input);
  }

  useEffect(() => {
    if (active) pageTop.current?.closest('.industry-page-shell')?.scrollTo({top: 0});
  }, [page, work?.id, active, generation.pending?.requestKey]);

  return <div className="qh-workspace" ref={pageTop}>
    <header className="qh-header">
      <h1>千汇工作台</h1>
      <div className="qh-row">
        <button className="qh-button" type="button" onClick={() => setSourceOpen(true)} disabled={!source}><Database size={16} aria-hidden="true"/>素材库</button>
        <button className="qh-button" type="button" aria-pressed={page === 'works'} disabled={page === 'works'} onClick={() => navigate('works')}><Files size={16} aria-hidden="true"/>我的作品</button>
        {page !== 'compose' && <button type="button" className="qh-button qh-primary" onClick={() => navigate('compose')}><PenLine size={16} aria-hidden="true"/>开始创作</button>}
      </div>
    </header>

    {sourceError && !useNotes && <div className="qh-status" role="alert"><p>{sourceError}</p><button type="button" className="qh-link" onClick={() => setSourceVersion(value=> value+1)}>重新读取素材库</button></div>}
    {generation.pending && <div className="qh-status" role="status">
      <p>{generation.busy ? <><LoaderCircle className="qh-spinner" size={16}/>正在{formats[generation.pending.input.kind].label}…</> :
        (repeatsReceipt ? generation.error : receiptMessage) || ({running:'上次创作还在进行中。', uncertain:'上次创作结果待核对。', failed:'上次创作未完成。',missing:'未找到上次提交。'} as Record<string,string>)[generation.receipt?.status || ''] || '有一份创作等待核对结果。'}</p>
      {!generation.busy && <div className="qh-row">
        <button className="qh-button" type="button" onClick={() => void generation.check()}>核对原结果</button>
        {(generation.receipt?.status === 'failed' || generation.receipt?.status === 'missing') && <>
          <button className="qh-button" type="button" onClick={() => void generation.run(generation.pending!.input, true)}>{generation.receipt.status === 'missing' ? '继续原提交' : '重新生成'}</button>
          <button className="qh-link" type="button" onClick={generation.dismiss}>返回编辑</button>
        </>}
      </div>}
    </div>}
    {generation.receipt?.status === 'uncertain' && generation.pending && <button className="qh-link" type="button" onClick={generation.defer}>保留此回执，继续其他创作</button>}
    {generation.deferred.length > 0 && <details className="qh-references qh-deferred"><summary>待核对的创作 · {generation.deferred.length}</summary>
      {generation.deferred.map(entry => <div className="qh-row" key={entry.requestKey}><span>{formats[entry.input.kind].label} · {entry.input.topic.slice(0,40) || '推荐选题'}</span><button className="qh-link" disabled={blocked} onClick={() => void generation.reopen(entry)}>核对结果</button></div>)}
    </details>}
    {generation.error && !repeatsReceipt && <p className="qh-error" role="alert">{generation.error}</p>}
    {notice && <p role="status" className="qh-muted">{notice}</p>}

    {page === 'compose' && <section aria-labelledby="qh-compose">
      <h2 id="qh-compose">找选题、写内容</h2>
      <div className="qh-formats" role="group" aria-label="创作类型">{qianhuiKinds.map(value => {
        const Icon = icons[value];
        return <button key={value} type="button" aria-pressed={value === kind} onClick={() => selectKind(value)}><Icon size={21} strokeWidth={1.6} aria-hidden="true"/><span>{formats[value].label}</span></button>;
      })}</div>
      <form className="qh-sheet qh-compose" onSubmit={event => { event.preventDefault(); generate(); }}>
        <fieldset className="qh-options"><legend>{optionLabel}</legend><div className="qh-row">
          {options.map(value => <button key={value} className="qh-choice" type="button" aria-pressed={draft.option === value} onClick={() => updateDraft({option: value})}>{value}</button>)}
        </div></fieldset>
        <div className="qh-prompt-head"><label htmlFor="qh-topic">{kind === 'topics' ? '想找哪方面的选题？' : kind === 'moments' && draft.option === '润色改稿' ? '粘贴要润色的原文' : '这次想写什么？'}{kind === 'topics' && !useNotes && <small>选填</small>}</label>
          {kind !== 'topics' && <button type="button" className="qh-link" aria-expanded={chooseTopic} onClick={() => setChooseTopic(current => !current)}>从已有选题中选</button>}
        </div>
        {chooseTopic && <div className="qh-topic-picker">
          {loading ? <p role="status">正在读取选题…</p> : worksError ? <p role="alert">{worksError} <button type="button" className="qh-link" onClick={() => setWorksVersion(v=>v+1)}>重试</button></p> :
            storedTopics.length ? storedTopics.map(item => <div key={item.id}><strong>{item.title}{item.originalTopics ? ' · 原版选题卡' : ''}</strong>{(item.topics ?? item.originalTopics)!.map((topic, index) => <button type="button" key={index} onClick={() => useTopic(kind, [topic.title,topic.angle,topic.hook].filter(Boolean).join('\n').slice(0,2000))}>{topic.title}<ArrowRight size={14}/></button>)}</div>) :
            <p>还没有选题。<button type="button" className="qh-link" onClick={() => selectKind('topics')}>去找选题</button></p>}
        </div>}
        <textarea id="qh-topic" ref={field} rows={4} placeholder={placeholder} value={draft.topic} maxLength={2000} onChange={event=>updateTopic(event.target.value)}/>
        <div className="qh-notes">
          <label><input type="checkbox" checked={useNotes} disabled={intent.declined}
            onChange={event=>updateDraft({useNotes:event.target.checked})}/>参考我的得到大脑</label>
          <span className="qh-muted" role="status">{intent.declined?'按你的要求，本次不查个人笔记。'
            : !useNotes && intent.requested?'已关闭个人笔记检索，请直接提供创作素材。'
            : !useNotes?(kind==='topics'||kind==='moments'?'可以直接说“帮我把今天录的东西写个朋友圈”。':'可以按主题查笔记，或指定某一天的录音。')
            : needsDay?'请写明一个录音或笔记创建日，例如“昨天”。'
            : intent.date?'将查找「'+intent.date+'」的'+(intent.recordingsOnly?'录音转写':'笔记')+'，按北京时间的笔记创建日筛选。'
            : '将按主题检索当前空间的个人笔记。'}</span>
        </div>
        <div className="qh-compose-bottom">
          {kind === 'topics' ? <label className="qh-count">推荐数量<select value={count} onChange={event =>setCount(Number(event.target.value))}><option value={3}>3 条</option><option value={5}>5 条</option></select></label> : <span/>}
          <button type="submit" className="qh-button qh-primary" disabled={!canGenerate}>{action}<ArrowRight size={16}/></button>
        </div>
        {!useNotes && <div className="qh-footer"><Database size={14} aria-hidden="true"/>{source?.ready ? source.fileName || source.libraryName || '千汇素材库' : source?.message || (sourceError ? '素材库暂不可用' : '正在读取素材库…') }
          {source && !source.ready && (source.canConfigure ? <button className="qh-link" type="button" onClick={()=>setSourceOpen(true)}>选择素材库</button> : <span>请联系管理员</span>)}
        </div>}
      </form>
    </section>}

    {page === 'works' && <section><div className="qh-row qh-top"><h2>我的作品</h2><button type="button" className="qh-button" disabled={loading} onClick={() => setWorksVersion(v=>v+1)}><RefreshCw size={15}/>刷新</button></div>
      {loading ? <p className="qh-muted" role="status">正在读取作品…</p> : worksError ? <p className="qh-error" role="alert">{worksError}</p> : !works.length ?
        <div className="qh-empty"><Files size={26} strokeWidth={1.5}/><h3>还没有作品</h3><button type="button" className="qh-button" onClick={()=>navigate('compose')}>开始创作</button></div> :
        <div className="qh-works">{works.map(item => <button type="button" className="qh-work-row" key={item.id} onClick={() => showWork(item)}><div><span>{formats[item.kind].label}{item.originalTopics ? ' · 已保留原版选题卡' : ''}</span><strong>{item.title}</strong></div><time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleDateString('zh-CN',{month:'short',day:'numeric'})}</time><ArrowRight size={16}/></button>)}</div>}
    </section>}
    {page === 'work' && work && <QianhuiWorkPage key={work.id} api={api} work={work} blocked={blocked} onEditing={setEdited} onBack={() => navigate('works')} onUseTopic={useTopic} onGenerate={input => void generation.run(input)} onSave={showWork} onDelete={() => { setWork(null);setPage('works');setNotice('作品已删除'); }}/>}
    {sourceOpen && active && <QianhuiSourceDialog api={api} source={source} isAdmin={isAdmin} onSource={result=>{setSource(result);setSourceError('');}} onClose={()=>{setSourceOpen(false);setSourceVersion(v=>v+1);}}/>}
  </div>;
}
