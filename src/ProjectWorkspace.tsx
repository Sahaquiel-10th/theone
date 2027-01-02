import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Archive,ArrowLeft,ArrowUpRight,Check,ChevronDown,ChevronRight,Ellipsis,Folder,FolderOpen,FolderPlus,History,MessageSquare,MessagesSquare,PanelLeft,PenLine,Pin,Plus,Search,SquarePen,X} from 'lucide-react';
import {SettingsDialog} from './SettingsControls';
import type {api as Api} from './oneApi';
import SessionManager from './SessionManager';
import {ProjectFolder,ProjectFolderButton} from './ProjectFolder';
import {createFolderProject,UnconfirmedProjectCreation} from './projectFolderApi';
import {saveProjectChatChange,type ChatChange} from './projectChatChange';
import {useProjectSessions} from './useProjectSessions';
import {buildDirectory,type Directory,type Project,type ProjectChat,type ProjectEntry} from './projectDirectory';
import {windowsFolderHint} from './folderPickerHint';
import './project-workspace.css';

type Page={kind:'assistant'|'all'|'history'|'sessions'}|{kind:'project';id:string}|{kind:'chat';id:string;fromSessions?:boolean};
type Topic={mainId:string;topicId?:string;latestMessageId?:string};
type Editor=({kind:'create';join?:string;draft?:string}|{kind:'work';draft:string}|{kind:'move';id:string}|{kind:'rename';id:string}|
  {kind:'actions'|'rename-chat'|'archive';chat:ProjectChat})&{topic?:Topic;subject?:ProjectChat};
type Feedback={message:string;chat:ProjectChat};
const empty:Directory={projects:[],conversations:[]};

export function useProjectWorkspace(api:typeof Api,enabled:boolean,revision:string,actions:{
  enter:()=>void;assistant:()=>void;draft:(id:string,text:string)=>void;
  archived:(chat:ProjectChat)=>void;open:(id:string)=>void;
  changed?:(chat:ProjectChat)=>void;
}){
  const [directory,setDirectory]=useState(empty);
  const [page,setPage]=useState<Page>({kind:'assistant'});
  const [editor,edit]=useState<Editor>();
  const [folderOpen,setFolderOpen]=useState(false);
  const [filter,setFilter]=useState('');
  const [initialSessionId,focusSession]=useState<string>();
  const [epoch,setEpoch]=useState(0);
  const manager=useProjectSessions(api,enabled&&page.kind==='sessions',epoch);
  const [error,setError]=useState('');
  const [feedback,notify]=useState<Feedback>();
  useEffect(()=>{
    if(!feedback)return;
    const timer=window.setTimeout(()=>notify(undefined),8000);
    return()=>window.clearTimeout(timer);
  },[feedback]);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0);
  const serial=useRef(0),target=useRef(0),writing=useRef(false);
  const index=useMemo(()=>buildDirectory(directory),[directory]);
  const selected=page.kind==='chat'?index.chats.get(page.id):undefined;
  const project=page.kind==='project'?index.projects.get(page.id):index.projectFor(selected);
  const refresh=useCallback(()=>setReload(n=>n+1),[]);
  const reset=useCallback(()=>{target.current++;setFolderOpen(false);setPage({kind:'assistant'});edit(undefined);setError('');notify(undefined);},[]);
  useEffect(()=>{
    if(!enabled){reset();setDirectory(empty);setEpoch(0);setFilter('');return;}
    const token=++serial.current,controller=new AbortController();
    const live=()=>token===serial.current;
    const timeout=AbortSignal.timeout(15000);
    const signal=AbortSignal.any?AbortSignal.any([controller.signal,timeout]):timeout;
    const read=(path:string)=>api<Directory>(path,{signal});
    setLoading(true);
    void (async()=>{
      try{
        const data=await read('/api/projects');
        if(!live())return;
        setDirectory(data);
      }catch(e){if(live())setError(e instanceof Error?e.message:'暂时无法读取项目，请重新载入。');}
      finally{if(live())setLoading(false);}
    })();
    return()=>{serial.current++;controller.abort();};
  },[enabled,revision,api,reload,reset]);
  function go(next:Page,scope='',sessionId?:string){
    target.current++;
    notify(undefined);
    actions.enter();setFolderOpen(false);setError('');edit(undefined);
    setPage(next);
    if(next.kind==='sessions'){setEpoch(value=>value+1);setFilter(scope);focusSession(sessionId);refresh();}
    if(next.kind==='chat')actions.open(next.id);
  }
  function open(id:string,fromSessions=false){
    const entry=directory.conversations.find(c=>c.id===id)||manager.sessions.find(c=>c.id===id);
    if(!entry){setError('这段会话已变化，请重新载入。');return;}
    if(entry.archived){actions.archived(entry);return;}
    if(entry.pastTopic){setError('这是之前的话题。选中需要的消息，再在新对话中继续。');return;}
    if(entry.coordinatorMain){reset();actions.assistant();return;}
    go({kind:'chat',id,fromSessions});
  }
  function backToSessions(){
    target.current++;actions.enter();setFolderOpen(false);setError('');edit(undefined);notify(undefined);
    setPage({kind:'sessions'});
  }
  function write(run:(current:()=>boolean)=>Promise<void>){
    if(writing.current)return;
    const dest=target.current;
    writing.current=true;setBusy(true);setError('');notify(undefined);
    void run(()=>target.current===dest).catch(e=>{
      if(target.current!==dest)return;
      if(e instanceof UnconfirmedProjectCreation)go({kind:'all'});
      setError(e instanceof Error?e.message:'还没有保存，请核对项目后再试。');
    })
      .finally(()=>{writing.current=false;setBusy(false);refresh();});
  }
  const mutate=<T,>(suffix:string,body:object,method='POST')=>api<T>('/api/projects'+suffix,{method,body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  async function addChat(current:()=>boolean,parent?:Pick<ProjectEntry,'id'|'legacyId'>,text=''){
      const result=await mutate<{conversation:ProjectChat;project?:Project}>('/chats',parent?.legacyId?{legacyId:parent.legacyId}:{folderId:parent?.id});
      const chat=result.conversation;
      if(!chat?.id||(parent&&!parent.legacyId&&chat.folderId!==parent.id))
        throw new Error('还没确认对话所属的项目，请重新载入后核对。');
      setDirectory(old=>({...old,projects:result.project?[...old.projects.filter(p=>p.id!==result.project!.id),result.project]:old.projects,
        conversations:[chat,...old.conversations.filter(c=>c.id!==chat.id).map(c=>c.id===parent?.legacyId?{...c,folderId:chat.folderId}:c)]}));
      if(text)actions.draft(chat.id,text);
      if(current())go({kind:'chat',id:chat.id});
  }
  function createChat(parent?:ProjectEntry,text=''){
    write(current=>addChat(current,parent,text));
  }
  function continueSession(text:string,projectId?:string){
    const parent=projectId?index.projects.get(projectId):undefined;
    if(projectId&&(!parent||parent.legacyId)){setError('项目已变化，请重新载入，再选择要继续的项目。');return;}
    createChat(parent,text);
  }
  function startMove(id:string,subject=index.chats.get(id)){
    setError('');notify(undefined);
    const m=index.main;
    edit({kind:'move',id,subject,topic:m&&id===m.id?{mainId:m.id,topicId:m.topicId,latestMessageId:m.latestMessageId}:undefined});
  }
  async function updateChat(chat:ProjectChat,patch:ChatChange,current:()=>boolean){
    const saved=await saveProjectChatChange(api,chat,patch);
    setDirectory(old=>({...old,conversations:old.conversations.map(c=>c.id===chat.id?{...c,...saved,folderId:saved.folderId}:c)}));
    actions.changed?.(saved);
    if(!current())return;
    edit(undefined);
    const obsoleteHistory=page.kind==='project'&&project?.legacyId===chat.id;
    if(saved.archived){
      if(page.kind==='chat'&&page.id===chat.id){
        if(page.fromSessions)backToSessions();
        else if(chat.folderId)go({kind:'project',id:chat.folderId});
        else go({kind:'sessions'});
      }else if(obsoleteHistory)go({kind:'history'});
    }else if(obsoleteHistory&&'folderId' in patch)go({kind:'chat',id:chat.id});
    const message=saved.archived?'对话已归档，记录已保留。':'title' in patch?'对话已重命名。':
      saved.folderId?'已移至「'+(index.projects.get(saved.folderId)?.name??'新项目')+'」。':'已移出项目，原对话已保留。';
    notify({message,chat:saved});
  }
  async function move(id:string,folderId:string|null,current:()=>boolean){
    const main=index.main;
    if(main&&id===main.id){
      if(!editor?.topic||editor.topic.mainId!==id||editor.topic.topicId!==main.topicId||editor.topic.latestMessageId!==main.latestMessageId)
        throw new Error('助理对话已变化，请关闭后重新选择要加入的话题。');
      const {conversation}=await mutate<{conversation:ProjectChat}>('/topic',{folderId,...editor.topic});
      setDirectory(old=>({...old,conversations:[conversation,...old.conversations.filter(c=>c.id!==conversation.id)]}));
      if(current())go({kind:'chat',id:conversation.id});
      return;
    }
    if(!editor?.subject||editor.subject.id!==id)throw new Error('对话已变化，请关闭后重新选择。');
    await updateChat(editor.subject,{folderId},current);
  }
  function moveHere(id:string,folderId:string|null){
    write(async current=>{await move(id,folderId,current);if(current())edit(undefined);});
  }
  function change(p:Project,patch:{name?:string;pinned?:boolean}){
    write(async current=>{
      const {project}=await mutate<{project:Project}>('/'+encodeURIComponent(p.id),patch,'PATCH');
      setDirectory(old=>({...old,projects:old.projects.map(v=>v.id===project.id?project:v)}));
      if(current())edit(undefined);
    });
  }
  function save(name:string){
    if(editor?.kind==='rename-chat'){write(current=>updateChat(editor.chat,{title:name},current));return;}
    if(editor?.kind==='rename'){const p=index.projects.get(editor.id);if(p)change(p,{name});else setError('项目已变化，请关闭后重新打开。');return;}
    if(editor?.kind!=='create')return;
    write(async current=>{
      const {project}=await createFolderProject(api,name);
      setDirectory(old=>({...old,projects:[project,...old.projects.filter(v=>v.id!==project.id)]}));
      if(!current())return;
      if(editor.join){
        edit({kind:'move',id:editor.join,subject:editor.subject,topic:editor.topic});
        try{await move(editor.join,project.id,current);if(current())edit(undefined);}
        catch(e){throw new Error('项目「'+project.name+'」已创建。'+(e instanceof Error?e.message:'请从列表中重新选择项目。'));}
      }else{
        // Creation has committed. A lost chat response cannot justify creating
        // another project or opening the native folder picker a second time.
        edit(undefined);
        try{await addChat(current,project,editor.draft);}
        catch{if(current()){go({kind:'project',id:project.id});setError('项目已创建，请先查看对话列表。如果没有对话，点「新对话」继续。');}}
      }
    });
  }
  return {api,enabled,page,selected,project,index,editor,folderOpen,setFolderOpen,filter,manager,epoch,busy,error,loading,reset,go,open,
    edit:(next?:Editor)=>{setError('');notify(undefined);edit(next);},
    confirmChatModel:(id:string,modelId:string)=>{
      setDirectory(old=>({...old,conversations:old.conversations.map(c=>c.id===id?{...c,modelId}:c)}));
      refresh();
    },
    archive:(chat:ProjectChat)=>write(current=>updateChat(chat,{archived:true},current)),
    feedback,dismiss:()=>notify(undefined),initialSessionId,
    refresh,createChat,continueSession,backToSessions,change,moveHere,startMove,save,clear:()=>setError('')};
}
type Space=ReturnType<typeof useProjectWorkspace>;

export function ProjectRail({space:s,active,home,tools}:{space:Space;active:boolean;home:()=>void;tools:ReactNode}){
  const [folded,fold]=useState<string[]>([]);
  const toggle=(id:string)=>fold(old=>old.includes(id)?old.filter(v=>v!==id):[...old,id]);
  const [expandedProjects,expand]=useState<string[]>([]);
  const currentId=s.project?.id;
  useEffect(()=>{
    if(!currentId)return;
    expand(old=>old.includes(currentId)?old:[...old,currentId]);
    fold(old=>old.filter(v=>v!=='@projects'));
  },[currentId,s.selected?.id]);
  const parent=active&&s.project&&!s.project.legacyId?s.project:undefined;
  const recent=s.index.recent.slice(0,4);
  const chat=(c:ProjectChat)=><button type="button" key={c.id} aria-current={active&&s.selected?.id===c.id||undefined} title={c.title} onClick={()=>s.open(c.id)}><MessageSquare/><span>{c.title}</span></button>;
  const current=(kind:Page['kind'])=>active&&s.page.kind===kind?'page':undefined;
  return <>
    <div className="fluid-rail-top">
      <button type="button" aria-label="ONE 助理" title="ONE 助理" aria-current={current('assistant')} onClick={home}><MessageSquare/><span className="project-long">ONE 助理</span><span className="project-short">助理</span></button>
      <button type="button" aria-label="新对话" title={parent?'在「'+parent.name+'」中新建对话':'新对话'} disabled={s.busy} onClick={()=>s.createChat(parent)}><SquarePen/><span>新对话</span></button>
      <button type="button" aria-label="会话管理器" title="会话管理器" aria-current={current('sessions')} onClick={()=>s.go({kind:'sessions'})}><MessagesSquare/><span className="project-long">会话管理器</span><span className="project-short">会话</span></button>
      <button type="button" aria-label="全部项目" title="全部项目" className="one-project-compact" aria-current={current('all')} onClick={()=>s.go({kind:'all'})}><Folder/><span>项目</span></button>
      {tools}
    </div>
    <div className="fluid-rail-tasks one-project-tree" aria-label="项目和最近对话">
      {recent.length>0&&<><div className="directory-label"><button type="button" aria-expanded={!folded.includes('@recent')} onClick={()=>toggle('@recent')}>最近对话<ChevronDown/></button></div>
        {!folded.includes('@recent')&&recent.map(chat)}</>}
      <div className="directory-label"><button type="button" aria-expanded={!folded.includes('@projects')} onClick={()=>toggle('@projects')}>项目<ChevronDown/></button>
        <button type="button" aria-label="查找所有项目" title="查找所有项目" onClick={()=>s.go({kind:'all'})}><Search/></button>
        <button type="button" aria-label="新建项目" title="新建项目" onClick={()=>s.edit({kind:'create'})}><Plus/></button>
      </div>
      {!folded.includes('@projects')&&s.index.list.map(p=>{
        const expanded=expandedProjects.includes(p.id);
        return <div key={p.id} className="directory-node">
          <div><button type="button" aria-expanded={expanded} title={expanded?'收起项目':'展开项目'} aria-label={(expanded?'收起':'展开')+p.name} onClick={()=>expand(old=>old.includes(p.id)?old.filter(v=>v!==p.id):[...old,p.id])}>{expanded?<ChevronDown/>:<ChevronRight/>}</button>
          <button type="button" aria-current={active&&s.page.kind==='project'&&s.project?.id===p.id||undefined} title={p.name} onClick={()=>s.go({kind:'project',id:p.id})}>{p.pinned?<Pin/>:<Folder/>}<span>{p.name}</span></button>
          <button type="button" title="在项目中新建对话" aria-label={'在'+p.name+'中新建对话'} disabled={s.busy} onClick={()=>s.createChat(p)}><Plus/></button></div>
          {expanded&&<section>{p.chats.slice(0,6).map(chat)}{p.chats.length>6?<button type="button" onClick={()=>s.go({kind:'project',id:p.id})}>查看全部 {p.chats.length} 段</button>:!p.chats.length?<small>点 + 开始对话</small>:null}</section>}
        </div>;
      })}
      <button type="button" onClick={()=>s.go({kind:'all'})}><PanelLeft/><span>全部项目 · {s.index.list.length}</span></button>
      {!!s.index.history.length&&<button type="button" onClick={()=>s.go({kind:'history'})}><History/><span>历史项目 · {s.index.history.length}</span></button>}

    </div>
  </>;
}

export function ProjectHome({space:s,name}:{space:Space;name:string}){
  const last=s.index.recent[0];
  return <div className="project-welcome">
    <div className="one-awake-eye" aria-hidden="true"><i/></div>
    <h1>{name?name+'，':''}今天想做点什么？</h1>
    {last&&<button type="button" onClick={()=>s.open(last.id)}><MessageSquare size={19}/><span><small>继续上次</small><strong>{last.title}</strong></span><ArrowUpRight size={17}/></button>}
  </div>;
}

function ProjectDirectory({space:s}:{space:Space}){
  const [query,setQuery]=useState('');
  const history=s.page.kind==='history';
  const matches=(history?s.index.history:s.index.list).filter(p=>[p.name,...p.chats.map(c=>c.title)].some(t=>t.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  return <section className="project-index">
    <header><h1>项目</h1><button type="button" className="one-project-primary" onClick={()=>s.edit({kind:'create'})}><Plus/>新建项目</button></header>
    <div className="project-tabs">{(['all','history'] as const).map((kind,i)=><button type="button" key={kind} aria-pressed={kind===s.page.kind} onClick={()=>s.go({kind})}>{i?'历史项目':'全部项目'}</button>)}</div>
    <label className="project-find"><Search/><input type="search" placeholder="搜索项目或对话名称" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {history&&<p>打开以前的对话可以接着聊。新增对话后，项目会出现在「全部项目」。</p>}
    <div className="project-rows">{matches.map(p=><button type="button" key={p.id} onClick={()=>s.go({kind:'project',id:p.id})}>{p.pinned?<Pin/>:<Folder/>}<span>{p.name}</span><small>{p.chats.length} 段对话</small><ChevronRight/></button>)}
      {!matches.length&&<p>{s.loading?'正在读取项目…':query?'没有匹配的项目。':history?'暂无历史项目。':'新建一个项目，把相关对话和文件放在一起。'}</p>}</div>
  </section>;
}

function ChatActions({space:s,chat}:{space:Space;chat:ProjectChat}){
  return <button type="button" className="project-chat-actions" aria-haspopup="dialog" disabled={s.busy}
    title="对话操作" aria-label={'管理对话「'+chat.title+'」'} onClick={()=>s.edit({kind:'actions',chat})}>
    <Ellipsis aria-hidden="true"/>
  </button>;
}

export function ProjectPages({space:s,thread,home}:{space:Space;thread:ReactNode;home:()=>void}){
  const {page,project:p,selected}=s;
  const manager=page.kind==='sessions';
  return <>
    {s.epoch>0&&<div className="project-sessions" hidden={!manager}>
      <SessionManager busy={s.busy} loading={s.manager.loading} sessions={s.manager.sessions} targets={s.index.list} epoch={s.epoch} error={s.manager.error} onRetry={s.manager.retry}
        projectId={s.filter||undefined} initialSessionId={s.initialSessionId} onOpen={id=>s.open(id,true)} onContinue={s.continueSession}/>

    </div>}
    {(page.kind==='all'||page.kind==='history')&&<ProjectDirectory space={s}/>}
    {page.kind==='project'&&p&&<section className="project-index">
      <header><button type="button" onClick={()=>s.go({kind:p.legacyId?'history':'all'})}><ArrowLeft/>{p.legacyId?'历史项目':'全部项目'}</button><button type="button" onClick={()=>s.go({kind:'sessions'},p.id)}><Search/>查找会话</button></header>
      <header><h1><FolderOpen/>{p.name}</h1>{!p.legacyId&&<>
        <button type="button" title="重命名" aria-label="重命名" onClick={()=>s.edit({kind:'rename',id:p.id})}><PenLine/></button>
        <button type="button" aria-pressed={!!p.pinned} disabled={s.busy} onClick={()=>s.change(p,{pinned:!p.pinned})}><Pin/>{p.pinned?'取消置顶':'置顶'}</button></>}</header>
      {!p.legacyId&&<ProjectFolder key={p.id} api={s.api} projectId={p.id}/>}
      <header><h2>对话</h2><button type="button" disabled={s.busy} className="one-project-primary" onClick={()=>s.createChat(p)}><Plus/>新对话</button></header>
      <div className="project-rows">{p.chats.map(c=><div className="project-chat-row" key={c.id}>
        <button type="button" title={c.title} onClick={()=>s.open(c.id)}>
          <MessageSquare/><span>{c.title}</span><small>{new Date(c.updatedAt).toLocaleDateString()}</small>
        </button>
        <ChatActions space={s} chat={c}/>
      </div>)}
        {!p.chats.length&&<p>在这里开始第一段对话，或从已有对话中点「加入项目」。</p>}</div>
    </section>}
    {page.kind==='chat'&&selected&&<div className="project-dialogue">
      <header>
        {page.fromSessions&&<button type="button" aria-label="返回会话管理器" title="返回会话管理器" onClick={s.backToSessions}><ArrowLeft/></button>}
        {p?<button type="button" className="project-breadcrumb" title={p.name} onClick={()=>s.go({kind:'project',id:p.id})}><Folder/><span>{p.name}</span><ChevronRight/></button>:
          !page.fromSessions&&<button type="button" title="会话管理器" onClick={()=>s.go({kind:'sessions'})}><ArrowLeft/><MessagesSquare/>会话</button>}
        <strong title={selected.title}>{selected.title}</strong>
        {p&&!p.legacyId&&<ProjectFolderButton key={p.id} open={s.folderOpen} setOpen={s.setFolderOpen} api={s.api} projectId={p.id} name={p.name}/>}
        {!selected.folderId&&<button type="button" className="project-move" aria-label="加入项目" title="加入项目" onClick={()=>s.startMove(selected.id)}><FolderPlus/><span>加入项目</span></button>}
        <button type="button" aria-label={p?'在当前项目新建对话':'新对话'} title="新对话" disabled={s.busy} onClick={()=>s.createChat(p)}><SquarePen/></button>
        <ChatActions space={s} chat={selected}/>
      </header>{thread}
    </div>}
    {((page.kind==='chat'&&!selected)||(page.kind==='project'&&!p))&&<div className="project-missing">{s.loading?'正在读取…':'这条记录已经变化。'}<button type="button" onClick={home}>回到 ONE</button></div>}
  </>;
}

function ProjectForm({space:s,rename}:{space:Space;rename?:Project}){
  const [name,setName]=useState(rename?.name??'');
  const hint=windowsFolderHint();
  const valid=!!name.trim();
  return <form className="project-form" onSubmit={event=>{event.preventDefault();if(!s.busy&&(!rename||valid))s.save(name.trim());}}>
    <label>项目名称{!rename&&<small>可选</small>}
      <input type="text" data-dialog-focus name="name" autoComplete="off" placeholder={rename?'输入项目名称':'默认使用文件夹名称'} value={name}
        onChange={event=>setName(event.target.value)} disabled={s.busy} required={!!rename} maxLength={48}/>
    </label>
    {rename?<button type="submit" disabled={!valid||s.busy}>{s.busy?'正在保存…':'保存'}</button>:<>
      <button type="submit" className="create-from-folder" disabled={s.busy}>
        <FolderOpen size={20}/>{s.busy?'等待选择文件夹…':'选择本机文件夹'}<ChevronRight size={16}/>
      </button>
      <p role="status">{s.busy?'请在电脑弹出的窗口中选择或新建文件夹。点「取消」即可返回，不会创建项目。':
        '选择或新建一个文件夹，允许 ONE 按要求读写其中的文件。这个项目里的所有对话共用它。'}</p>
      {hint&&<p>{hint}</p>}
    </>}
  </form>;
}

function ChatNameForm({space:s,chat}:{space:Space;chat:ProjectChat}){
  const [name,setName]=useState(chat.title);
  const valid=name.trim()!==chat.title&&!!name.trim()&&Array.from(name.trim()).length<=48;
  return <form className="project-form" onSubmit={e=>{e.preventDefault();if(valid&&!s.busy)s.save(name.trim());}}>
    <label>对话名称
      <input type="text" autoComplete="off" value={name} placeholder="输入对话名称" required disabled={s.busy}
        data-dialog-focus onFocus={e=>e.currentTarget.select()} onChange={e=>setName(e.target.value)}/>
      {Array.from(name.trim()).length>48&&<small role="status">最多 48 个字</small>}
    </label>
    <button type="submit" disabled={s.busy||!valid}>{s.busy?'正在保存…':'保存'}</button>
  </form>;
}

function ChatActionsList({space:s,chat}:{space:Space;chat:ProjectChat}){
  return <div className="settings-choice-list project-chat-options">
    <p>{chat.title}</p>
    <button type="button" disabled={s.busy} onClick={()=>s.edit({kind:'rename-chat',chat})}>
      <PenLine size={16}/>重命名对话
    </button>
    <button type="button" disabled={s.busy} onClick={()=>s.startMove(chat.id,chat)}>
      <FolderPlus size={16}/>{chat.folderId?'移至其他项目':'加入项目'}
    </button>
    <button type="button" disabled={s.busy} onClick={()=>s.edit({kind:'archive',chat})}>
      <Archive size={16}/>归档对话
    </button>
  </div>;
}

function ProjectDestinationList({space:s,editor:e}:{space:Space;editor:Editor&{kind:'move'}}){
  const folderId=e.subject?.folderId;
  if(!e.topic&&e.subject?.localMoveLocked)return <div className="settings-choice-list project-chat-options">
    <p>这段对话已经用过本机文件夹，保留在原处才能接着执行。你可以选取消息，带到其他项目继续聊。</p>
    <button type="button" disabled={s.busy} onClick={()=>s.go({kind:'sessions'},'',e.id)}>
      <MessagesSquare size={16}/>选取消息到新对话
    </button>
  </div>;
  return <div className="settings-choice-list project-chat-options">
    {s.index.main?.id===e.id?<p>将当前话题的文字加入项目。原对话、附件和执行记录留在助理里。</p>:
      <p>「{e.subject?.title}」的对话记录会一起移动，本机文件保留在原处。</p>}
    <button type="button" disabled={s.busy} onClick={()=>s.edit({kind:'create',join:e.id,topic:e.topic,subject:e.subject})}>
      <FolderPlus size={16}/>新建项目
    </button>
    {s.index.list.map(p=><button key={p.id} type="button" disabled={s.busy||p.id===folderId} onClick={()=>s.moveHere(e.id,p.id)}>
      <Folder size={16}/><span>{p.name}</span>{p.id===folderId&&<small>当前项目</small>}
    </button>)}
    {folderId&&<button type="button" disabled={s.busy} onClick={()=>s.moveHere(e.id,null)}>移出项目，保留对话</button>}
  </div>;
}

export function ProjectControls({space:s}:{space:Space}){
  const {editor:e,busy,feedback}=s;
  const notice=s.error&&<div role="alert" className="project-problem">
    <span>{s.error}</span>{e?.kind!=='create'&&<button type="button" onClick={()=>{s.edit(undefined);s.refresh();}}>重新载入</button>}
    <button type="button" aria-label="关闭提示" onClick={s.clear}><X size={14}/></button>
  </div>;
  if(!e)return notice||feedback&&<div role="status" className="project-problem project-success">
    <Check aria-hidden="true" size={16}/><span>{feedback.message}</span>
    {feedback.chat.archived?<button type="button" onClick={()=>{s.dismiss();s.open(feedback.chat.id);}}>查看归档</button>:
      feedback.chat.id!==s.selected?.id&&<button type="button" onClick={()=>s.open(feedback.chat.id)}>打开对话</button>}
    <button type="button" aria-label="关闭提示" onClick={s.dismiss}><X size={14}/></button>
  </div>||null;
  const title=e.kind==='work'?'在项目中开始':e.kind==='move'?(e.subject?.folderId?'移至其他项目':'加入项目'):
    e.kind==='create'?'新建项目':e.kind==='rename'?'重命名项目':e.kind==='actions'?'对话操作':
    e.kind==='rename-chat'?'重命名对话':'归档对话';
  return <SettingsDialog key={e.kind} title={title} onClose={()=>{if(!busy)s.edit(undefined);}}
    className="project-editor" closeDisabled={busy}>
    {e.kind==='work'?<div className="settings-choice-list project-chat-options">
      <p>{e.draft?'把输入框里的文字带到新对话，确认后再发送。':'选择项目后打开一段新对话。'}如需继续之前的工作，请打开原对话。</p>
      <button type="button" disabled={busy} onClick={()=>s.edit({kind:'create',draft:e.draft})}><FolderPlus size={16}/>新建项目</button>
      {s.index.list.map(p=><button key={p.id} type="button" disabled={busy} onClick={()=>s.createChat(p,e.draft)}><Folder size={16}/><span>{p.name}</span></button>)}
    </div>:e.kind==='actions'?<ChatActionsList space={s} chat={e.chat}/>:
      e.kind==='rename-chat'?<ChatNameForm space={s} chat={e.chat}/>:
      e.kind==='archive'?<form className="project-form" onSubmit={event=>{event.preventDefault();if(!busy)s.archive(e.chat);}}>
        <p>将「{e.chat.title}」归档后，对话、附件和成果都会保留。你可以在「已归档」里恢复。</p>
        <div className="project-confirm-actions">
          <button type="button" disabled={busy} onClick={()=>s.edit(undefined)}>取消</button>
          <button type="submit" disabled={busy}>{busy?'正在归档…':'确认归档'}</button>
        </div>
      </form>:e.kind==='move'?<ProjectDestinationList space={s} editor={e}/>:
        <ProjectForm space={s} rename={e.kind==='rename'?s.index.projects.get(e.id):undefined}/>}
    {notice}
  </SettingsDialog>;
}
