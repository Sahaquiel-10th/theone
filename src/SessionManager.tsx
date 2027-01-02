import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronUp, FilePlus2, FolderOpen, MessageSquareText, Search, X } from 'lucide-react';
import {
  canOpenCodex, initialSessionTarget, localTitle, sameSessionMessage, searchSessions, sessionDraft, sessionKey,
  sessionLimit, sessionSize, sessionTargets, sources, textLimit, visibleMessage,
  type ImportResult, type ImportSource, type LocalSession, type OneSession, type Session, type SessionMessage,
  type SessionTarget, type SourceFilter,
} from './sessionManagerData';
import './session-manager.css';

type Props = {
  sessions: OneSession[];
  projectId?: string;
  initialSessionId?: string;
  targets?: readonly SessionTarget[];
  epoch?: number;
  error?: string;
  onRetry?: () => void;
  busy?: boolean;
  loading?: boolean;
  onOpen: (id: string) => void;
  onContinue: (text: string, projectId?: string) => void;
};

const dateLabel = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
function sourceLabel(s: Session) {
  if (s.source === 'one') return s.codex ? 'ONE · Codex' : 'ONE';
  return sources[s.source] + ' · 本机';
}

// Keep imports text-only. Never resolve remote links or change the actual quoted draft.
function sessionPreviewText(raw:string,term:string,compact=false){
  if(raw.includes('```')||raw.length>64000)return raw;
  const plain=raw.split('\n').map(line=>{
    const text=line.replace(/^#{1,6}[ \t]+/,'').replace(/\*\*([^*]+)\*\*/g,'$1');
    if(!text.trim().startsWith('|')||!text.trim().endsWith('|'))return text;
    const cells=text.trim().slice(1,-1).split('|').map(cell=>cell.trim());
    return cells.every(cell=>/^:?-{3,}:?$/.test(cell))?'':cells.join('  ·  ');
  }).join('\n').replace(/\n{2,}/g,'\n');
  const result=compact?plain.replaceAll('|',' · ').replace(/\s+/g,' '):plain;
  return term&&raw.toLowerCase().includes(term.toLowerCase())&&!result.toLowerCase().includes(term.toLowerCase())?raw:result;
}

function Highlight({ content, term }: { content: string; term: string }) {
  const start = term ? content.toLowerCase().indexOf(term.toLowerCase()) : -1;
  if (start < 0) return <>{content}</>;
  return <>{content.slice(0, start)}<mark>{content.slice(start, start + term.length)}</mark>{content.slice(start + term.length)}</>;
}

function ImportPanel({ initial, paste, setPaste, onAdd, onCancel }: {
  initial: SourceFilter; onAdd: (result: ImportResult) => void; onCancel: () => void;
  paste: string; setPaste: (text:string) => void;
}) {
  const [source, setSource] = useState<LocalSession['source']>(paste ? 'doubao' : initial === 'deepseek' || initial === 'doubao' ? initial : 'codex');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const worker = useRef<Worker | null>(null);
  const folder = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
  }, []);

  function load(source: ImportSource, input: HTMLInputElement, directory: boolean) {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || busy) return;
    setProblem('');
    setBusy(true);
    function finish() {
      worker.current?.terminate();
      worker.current = null;
      setBusy(false);
    }
    function fail() {
      finish();
      setProblem('没能读取这些文件，请重新选择或分批添加。');
    }
    try {
      const reader = new Worker(new URL('./sessionManagerWorker.ts', import.meta.url), { type: 'module' });
      worker.current = reader;
      reader.onerror = fail;
      reader.onmessageerror = fail;
      reader.onmessage = ({ data }: MessageEvent<ImportResult>) => {
        if (worker.current !== reader) return;
        finish();
        if (data.sessions.length) return onAdd(data);
        setProblem(data.oversized ? '文件太大。请选单个 64 MB 以内的文件，或分批添加。'
          : source === 'codex' ? '没找到可读的会话，请选择 sessions 下的 rollout-*.jsonl 文件。'
          : '没读到对话。请先解压导出包，再选 conversations.json 或包含消息的 JSON 文件。');
      };
      reader.postMessage({ source, files, directory });
    } catch { fail(); }
  }

  function addPaste() {
    const body = paste.trim();
    if (!body) return;
    onAdd({ sessions: [{
      id: crypto.randomUUID(), updatedAt: new Date().toISOString(), title: localTitle(body), source: 'doubao',
      messages: [{ role: 'user', content: body }]
    }], skipped: 0, oversized: 0 });
  }

  return <div className="sm-import">
    <h3>添加本机会话</h3>
    <p>只在当前页面读取，刷新或退出后清空。勾选的文字可以带到 ONE，发送后才保存到对话。</p>
    <div className="sm-sources" role="group" aria-label="添加来源">
      {(['codex', 'deepseek', 'doubao'] as const).map(s => <button type="button" key={s} aria-pressed={source === s}
        disabled={busy} onClick={() => { setSource(s); setProblem(''); }}>{sources[s]}</button>)}
    </div>
    {source === 'doubao' ? <>
      <label>粘贴你在豆包里想接着聊的内容
        <textarea rows={6} value={paste} spellCheck={false} autoComplete="off" placeholder="在豆包中复制对话片段，粘贴到这里"
          onChange={e => setPaste(e.target.value)} />
      </label>
      <button type="button" className="sm-primary" disabled={!paste.trim()} onClick={addPaste}>添加片段</button>
    </> : <>
      {source === 'codex' ? <>
        <p>选择个人 Codex 的 <code>sessions</code> 文件夹，或只选其中的 <code>rollout-*.jsonl</code> 文件。</p>
        <details><summary>怎么找到会话文件夹？</summary>
          <p>Mac 选文件时按 ⌘ ⇧ G，输入 <code>~/.codex/sessions</code>。Windows 在地址栏输入 <code>%USERPROFILE%\.codex\sessions</code>。如果设过自定义目录，请找该目录下的 sessions。</p>
          <p>选文件夹时浏览器可能显示“上传”。这里仅在浏览器内解析会话文件，请只选 sessions 文件夹。</p>
        </details>
        <input type="file" multiple hidden ref={folder} {...{ webkitdirectory: '' }} onChange={e => load('codex', e.currentTarget, true)} />
      </> : <p>先解压 DeepSeek 导出的数据包，再选 <code>conversations.json</code> 或单个会话 JSON。多次生成的回答仅取当前或最后一个分支。</p>}
      <input key={source} type="file" hidden multiple ref={picker} accept={source === 'codex' ? '.jsonl' : '.json'} onChange={e => load(source, e.currentTarget, false)} />
      <div className="sm-actions">
        {source === 'codex' && <button type="button" disabled={busy} className="sm-primary" onClick={() => folder.current?.click()}><FolderOpen/>选择文件夹</button>}
        <button type="button" disabled={busy} className={source === 'deepseek' ? 'sm-primary' : ''} onClick={() => picker.current?.click()}><FilePlus2/>选择文件</button>
      </div>
      <small>单个文件最多 64 MB，每次最多读取 512 MB，优先读取最近修改的文件。</small>
    </>}
    {busy && <p role="status">正在本机读取…</p>}
    {problem && <p role="alert">{problem}</p>}
    <button type="button" className="sm-light" onClick={onCancel}>{busy ? '取消读取' : '返回会话'}</button>
  </div>;
}

type Result = ReturnType<typeof searchSessions>[number];

function SessionPreview({ result, term, projectId, destinations, onOpen, onContinue, busy, back, remove, pin }: Pick<Props, 'onOpen' | 'onContinue' | 'busy' | 'projectId'> & {
  destinations: ReadonlyMap<string,string>;
  result: Result; term: string; back: () => void; remove: () => void; pin: () => void;
}) {
  const { session, matches } = result;
  const { messages } = session;
  const [destination, setDestination] = useState('');
  const [match, setMatch] = useState(0);
  const [launched, setLaunched] = useState(false);
  const [chosen, setChosen] = useState(new Map<number, SessionMessage>());
  const [older, setOlder] = useState(0);
  const [newer, setNewer] = useState(0);
  const position = Math.min(match, Math.max(0, matches.length - 1));
  const focusIndex = matches[position] ?? Math.max(0, messages.length - 1);
  const start = Math.max(0, focusIndex - (matches.length ? 10 : 24) - older);
  const end = Math.min(messages.length, focusIndex + 15 + newer);
  const focusRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    const target = focusRef.current;
    if (el) el.scrollTop = target && matches.length ? target.offsetTop - 16 : el.scrollHeight;
  }, [focusIndex, matches.length]);

  function jump(direction: number) {
    setOlder(0);
    setNewer(0);
    setMatch((position + direction + matches.length) % matches.length);
  }
  function toggle(index: number, message: SessionMessage) {
    if (!chosen.size) setDestination(initialSessionTarget(destinations, session, projectId));
    setChosen(previous => {
      const next = new Map(previous);
      if (sameSessionMessage(next.get(index), message)) next.delete(index);
      else next.set(index, message);
      return next;
    });
  }
  const draft = sessionDraft(session, chosen, destinations, destination);
  const titleId = useId();

  // Keep the current preview while later pages reorder search results.
  return <section aria-labelledby={titleId} className="sm-preview" onFocusCapture={pin}>
    <div className="sm-preview-head">
      <button type="button" className="sm-back sm-light" onClick={back}><ArrowLeft/>列表</button>
      <div className="sm-preview-name">
        <small>{[sourceLabel(session), session.projectName].filter(Boolean).join(' · ')}</small>
        <h3 id={titleId} title={session.title}>{session.title}</h3>
      </div>
      {session.source === 'one' && !session.pastTopic && <button type="button" className="sm-primary" onClick={() => onOpen(session.id)}>打开原对话<ArrowUpRight/></button>}
      {canOpenCodex(session) && <a href={'codex://threads/' + session.id} onClick={() => setLaunched(true)} title="需要本机已安装 Codex，且能访问原会话">在 Codex 打开<ArrowUpRight/></a>}
    </div>
    {launched && <div className="sm-notice" role="status">
      如果没有跳转，请确认本机已安装 Codex 且保留了原会话。也可以勾选消息在 ONE 继续。
      <button type="button" className="sm-light" aria-label="关闭跳转说明" onClick={() => setLaunched(false)}><X/></button>
    </div>}
    {matches.length > 0 && <div className="sm-find">
      <small>匹配消息 {position + 1} / {matches.length}</small>
      {matches.length > 1 && <>
        <button type="button" className="sm-light" aria-label="上一条匹配" onClick={() => jump(-1)}><ChevronUp/></button>
        <button type="button" className="sm-light" aria-label="下一条匹配" onClick={() => jump(1)}><ChevronDown/></button>
      </>}
    </div>}
    <div ref={scrollRef} className="sm-transcript">
      {start > 0 && <button type="button" className="sm-light" onClick={() => setOlder(n => n + 25)}>查看更早消息</button>}
      {messages.slice(start, end).map((message, i) => {
        if (!visibleMessage(message)) return null;
        const index = i + start;
        const checked = sameSessionMessage(chosen.get(index), message);
        return <div key={index} ref={index === focusIndex ? focusRef : undefined} className="sm-message" data-checked={checked}>
          <label>
            <input type="checkbox" checked={checked} disabled={busy} aria-label={'引用第 ' + (index + 1) + ' 条消息'} onChange={() => toggle(index, message)} />
            {session.source === 'doubao' ? '摘录' : message.role === 'user' ? '你' : sources[session.source]}
          </label>
          <p><Highlight content={message.role==='assistant'?sessionPreviewText(message.content,term):message.content} term={term}/></p>
        </div>;
      })}
      {!messages.some(visibleMessage) && <p>这里暂时没有可预览的文字。打开原对话查看文件和进度。</p>}
      {end < messages.length && <button type="button" className="sm-light" onClick={() => setNewer(n => n + 25)}>查看更多消息</button>}
    </div>
    {chosen.size ? <div className="sm-footer sm-selection">
      <small role={draft.error ? 'alert' : 'status'}>{draft.error || '来自 ' + sources[session.source] + ' · 仅将勾选的文字放入草稿，不会自动发送。'}</small>
      <label className="sm-destination">带到
        <select aria-label="新对话位置" value={destination} disabled={busy} onChange={e => setDestination(e.target.value)}>
          <option value="">独立对话</option>
          {destination && !destinations.has(destination) && <option disabled value={destination}>请重新选择</option>}
          {!!destinations.size && <optgroup label="项目">
            {[...destinations].map(([id, name]) => <option key={id} value={id}>{name}
              {id === projectId ? '（当前项目）' : session.source === 'one' && id === session.projectId ? '（原项目）' : ''}</option>)}
          </optgroup>}
        </select>
      </label>
      <button type="button" disabled={busy} className="sm-light" onClick={() => setChosen(new Map())}>取消选择</button>
      <button type="button" className="sm-primary" disabled={!draft.text || busy}
        onClick={() => { if (draft.text && !busy) onContinue(draft.text, destination || undefined); }}>
        {busy ? '正在创建…' : '带入新对话（' + chosen.size + '）'}
      </button>
    </div> : <div className="sm-footer">
      <small role="status">{session.pastTopic ? '这是以前的话题，勾选消息后可以在新对话中继续。' :
        destinations.size ? '勾选消息，选择要接着聊的项目。' : '勾选消息，在 ONE 新对话里继续。'}</small>
      {session.source !== 'one' && <button type="button" className="sm-light" onClick={remove}>从列表移除</button>}
    </div>}
  </section>;
}

export default function SessionManager({ sessions, targets, projectId, initialSessionId, epoch, error, onRetry, onOpen, onContinue, busy, loading }: Props) {
  const [local, setLocal] = useState<LocalSession[]>([]);
  const [importing, setImporting] = useState(false);
  const [paste, setPaste] = useState('');
  const [query, setQuery] = useState('');
  const term = useDeferredValue(query.trim());
  const [source, setSource] = useState<SourceFilter>('all');
  const [project, setProject] = useState(projectId || '');
  const initialPick = initialSessionId ? 'one/' + initialSessionId : '';
  const [picked, setPicked] = useState(initialPick);
  const [notice, setNotice] = useState('');
  const [limit, setLimit] = useState(40);
  const list = useRef<HTMLDivElement>(null);

  const all = useMemo(() => [...sessions.map(s => ({ ...s, source: 'one' as const })), ...local], [sessions, local]);
  const projects = useMemo(() => new Map(sessions.filter(s => s.projectId).map(s => [s.projectId!, s.projectName || '未命名项目'])), [sessions]);
  const destinations = useMemo(() => sessionTargets(targets ?? []), [targets]);
  const results = useMemo(() => searchSessions(all, source, project, term), [all, source, project, term]);
  // A targeted handoff can arrive before the matching page. Never fall back
  // to the most recent conversation or a local import with the same ID.
  const current = picked ? results.find(r => sessionKey(r.session) === picked) : results[0];

  function reset(nextProject = '', nextPick = '') {
    setPicked(nextPick);
    setQuery('');
    setSource('all');
    setProject(nextProject);
    setNotice('');
  }
  // A fresh entry returns to the requested list, without resetting local
  // imports or a paste in progress. Back from a preview keeps the search.
  useLayoutEffect(() => {
    setImporting(false);
    reset(projectId, initialPick);
  }, [projectId, epoch, initialPick]);
  useEffect(() => { setLimit(40); if (list.current) list.current.scrollTop = 0; }, [project, term, source, epoch]);

  function add(result: ImportResult) {
    const merged = new Map(local.map(s => [sessionKey(s), s]));
    let size = local.reduce((n, s) => n + sessionSize(s), 0);
    const included = new Set<string>();
    let exceeded = result.oversized;
    for (const item of result.sessions) {
      const key = sessionKey(item);
      const prior = merged.get(key);
      const nextSize = size + sessionSize(item) - (prior ? sessionSize(prior) : 0);
      if ((!prior && merged.size >= sessionLimit) || nextSize > textLimit) { exceeded++; continue; }
      if (!prior || Date.parse(item.updatedAt) >= Date.parse(prior.updatedAt)) {
        merged.set(key, item);
        size = nextSize;
      }
      included.add(key);
    }
    setLocal([...merged.values()]);
    setImporting(false);
    if (result.sessions[0].source === 'doubao' && included.size) setPaste('');
    reset();
    setSource(result.sessions[0].source);
    setNotice(['已在本机读取 ' + included.size + ' 段会话',
      result.skipped && result.skipped + ' 项格式无法识别或缺少对话',
      exceeded && exceeded + ' 项超出容量，请分批选择或清空本机列表后再试'
    ].filter(Boolean).join('。'));
  }

  function removeCurrent() {
    if (!current || current.session.source === 'one') return;
    setLocal(local.filter(s => sessionKey(s) !== sessionKey(current.session)));
    setPicked('');
    setNotice('已从本机列表移除，原文件保留。');
  }

  const addLabel = paste ? '继续添加片段' : '添加本机会话';
  const addButton = <button type="button" onClick={() => setImporting(true)}><FilePlus2/>{addLabel}</button>;
  const checking = loading && !error;

  return <section className="one-session-manager" aria-label="会话管理器">
    <div className="sm-head">
      <h2>会话管理器</h2>
      {!importing && addButton}
    </div>
    {importing ? <ImportPanel initial={source} paste={paste} setPaste={setPaste} onAdd={add} onCancel={() => setImporting(false)}/> : <>
      <div className="sm-tools">
        <label><Search/><input type="search" autoComplete="off" spellCheck={false} aria-label="搜索会话" placeholder="搜索标题、项目或对话内容"
          value={query} onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && current && query.trim() === term) setPicked(sessionKey(current.session));
          }} onChange={e => { setQuery(e.target.value); setPicked(''); }}/></label>
        <select value={source} aria-label="会话来源" onChange={e => { setSource(e.target.value as SourceFilter); setPicked(''); }}>
          <option value="all">全部来源</option><option value="one">ONE</option><option value="managed">ONE 调用 Codex</option>
          <option value="codex">个人 Codex</option><option value="deepseek">DeepSeek</option><option value="doubao">豆包</option>
        </select>
        <select value={project} aria-label="所属项目" onChange={e => { setProject(e.target.value); setPicked(''); }}>
          <option value="">全部项目</option>
          {project && !projects.has(project) && <option value={project}>当前项目</option>}
          {[...projects].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      {!!error && <div className="sm-notice" role="alert">
        <span>{error}</span>
        {onRetry && <button type="button" onClick={onRetry}>重新加载</button>}
      </div>}
      {notice && <div className="sm-notice" role="status">{notice}<button type="button" className="sm-light" aria-label="关闭提示" onClick={() => setNotice('')}><X/></button></div>}
      {current ? <div className="sm-body" data-open={sessionKey(current.session) === picked}>
        <div className="sm-list">
          <div className="sm-count"><small role="status">{results.length} 段会话{checking ? ' · 继续读取中…' : error ? ' · 未读完' : ''}</small>
            {!!local.length && <button type="button" className="sm-light" onClick={() => {
              setLocal([]); reset(); setNotice('已清空本机列表，原文件保留。');
            }}>清空本机列表</button>}
          </div>
          <div className="sm-rows" ref={list}>
            {results.slice(0, limit).map(r => {
              const { session } = r;
              const at = Date.parse(session.updatedAt);
              return <div className="sm-item" key={sessionKey(session)} data-current={r === current}>
                <button type="button" className="sm-row" aria-current={r === current} title="预览会话"
                  onClick={() => setPicked(sessionKey(session))}>
                  <span><small title={session.projectName}>{[sourceLabel(session), session.projectName].filter(Boolean).join(' · ')}</small>
                    {Number.isFinite(at) && <time dateTime={session.updatedAt}>{dateLabel.format(at)}</time>}</span>
                  <strong><Highlight content={session.title} term={term}/></strong>
                  <span><Highlight content={sessionPreviewText(r.snippet,term,true)} term={term}/></span>
                </button>
                {session.source === 'one' && !session.pastTopic && <button type="button" className="sm-light sm-open"
                  aria-label={'打开「' + session.title + '」'} onClick={() => onOpen(session.id)}>打开<ArrowUpRight/></button>}
              </div>;
            })}
            {limit < results.length && <button type="button" className="sm-light" onClick={() => setLimit(n => n + 40)}>显示更多会话</button>}
          </div>
        </div>
        <SessionPreview key={JSON.stringify([sessionKey(current.session), term, epoch])} result={current} term={term}
          projectId={projectId} destinations={destinations} onOpen={onOpen}
          onContinue={onContinue} busy={busy} back={() => setPicked('')} remove={removeCurrent} pin={() => setPicked(sessionKey(current.session))}/>
      </div> : checking ? <div className="sm-empty" role="status">正在读取 ONE 会话…</div>
        : picked ? <div className="sm-empty">
          <h3>{error ? '暂时没能打开选中的会话' : '这段会话已变化或无法访问'}</h3>
          <button type="button" onClick={() => reset()}>查看全部会话</button>
        </div>
        : error && !all.length ? null : <div className="sm-empty">
        <MessageSquareText/>
        <h3>{error ? '已读取的会话中没有匹配项' : all.length ? '没有找到匹配的会话' : '在这里找到曾经聊过的事'}</h3>
        <p>{project && (source === 'codex' || source === 'doubao' || source === 'deepseek') ? '本机会话没有关联项目，切换到全部项目后再试。'
          : term || project ? '换个关键词，或在全部项目中查找。' : '可以添加本机 Codex 会话、DeepSeek 导出文件或豆包对话片段。'}</p>
        <div className="sm-actions">
          {(term || project || source !== 'all') && <button type="button" onClick={() => reset()}>清除筛选</button>}
        </div>
      </div>}
    </>}
  </section>;
}
