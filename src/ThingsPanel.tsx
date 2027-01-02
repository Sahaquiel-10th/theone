import {coordinatorInputFeedback,coordinatorInputHint} from './coordinatorInput';
import {ConversationTurns,indexConversationTurns,type ConversationTurn} from './ConversationTurn';
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {useFollowLatest} from './useFollowLatest';
import { MessageMarkdown, ImagePreview, hasInlineImage } from "./MessageMarkdown";
import { TaskReadAllButton } from './TaskReadAllButton';
import { matchesTimeoutReceipt, remainingResultAttachments } from './taskMessagePresentation';
import "./things-panel.css";
import "./personal-methods.css";
import {MethodDraftContext,MethodsButton,useResultMethods} from './PersonalMethods';
import type {MethodTarget} from './personalMethodActions';
import { transferStateLabel } from "./noviceUx";
import { ArrowLeft, ArrowUp, ArrowDownRight, ChevronLeft, ChevronRight, Search, Zap } from "lucide-react";
import { ActionMenu } from './ActionMenu';
import { privateImageUrl } from './coordinatorMessage';
import {MessageSources,type MessageSourceDetails} from './MessageSources';
import {WordReplyDownload} from './WordReplyDownload';
import {MessageAttachments} from './MessageAttachments';
import type {MessageAttachment} from './preview/dispatchPreviewState';
import {FluidSplitWorkspace} from './fluid/FluidSplitWorkspace';
import {taskEntryCategory} from './taskAttention';

type Thing = {
  id: string;
  title: string;
  updatedAt: string;
  archived?: boolean;
  messages: (MessageSourceDetails & { id?: string; role: string; content: string; requestId?:string; finishReason?:string; originalContent?: string; handoffInstruction?: string; imageUrl?: string; attachments?: MessageAttachment[] })[];
  messagesLoaded?: boolean;
  taskState?: 'active' | 'review' | 'ended' | 'history';
  outcome?: string;
  unread?: boolean;
};
export function ThingsPanel({
  turns = [],
  wordReplyIds,
  one,
  items,
  selectedId,
  drafts,
  onDraftChange,
  onSelect,
  onSend,
  onWorkbench,
  workbenchLabel = '在工作台继续 ↗',
  hasMore,
  onMore,
  loadingMore,
  executionDisabled = false,
  executionPreparing = false,
  executionContent,
  renderLocalProposal,
  destinationPicker,
  sendLabel = '发送',
  onExecuteDraft,
  onRemove,
  taskNotice,
  availableContent,
  onReadAll,
  unreadCount = 0,
  inline,
  fluid = false,
  onCloseDetail,
}: {
  turns?:ConversationTurn[];
  wordReplyIds?:string[];
  inline?:{inputRef?:React.RefObject<HTMLTextAreaElement|null>;replyId?:string;useReply?:(id:string,text:string)=>void;extras?:ReactNode;tools?:ReactNode;blocked:boolean;localLabel:string;prepareLocal?:()=>void;empty?:ReactNode};
  one?: ReactNode;
  items: Thing[];
  selectedId: string;
  drafts: Record<string, string>;
  onDraftChange: (id: string, text: string, expectedText?:string) => void;
  onSelect: (id: string) => void;
  onSend: (id: string, text: string) => void | Promise<void>;
  onWorkbench: (id: string) => void;
  workbenchLabel?: string | null;
  onRemove?: (id:string)=>Promise<void>;
  taskNotice?: ReactNode;
  /** Already-created work shares the normal reading pane, never the compact
   * notice's limited-height scrolling area. Opening it performs no execution. */
  availableContent?: ReactNode;
  onReadAll?: () => Promise<void>;
  unreadCount?: number;
  fluid?: boolean;
  /** Closing this view rejoins its surface; it never stops or deletes a task. */
  onCloseDetail?: () => void;
  hasMore: boolean;
  onMore: () => void;
  loadingMore: boolean;
  executionDisabled?: boolean;
  executionPreparing?: boolean;
  executionContent?: ReactNode;
  renderLocalProposal?: (messageId:string)=> ReactNode;
  destinationPicker?: ReactNode;
  sendLabel?: string;
  onExecuteDraft?: (id: string, text: string, source: HTMLElement) => Promise<void>;
}) {
  const [sending, setSending] = useState<string[]>([]),
    [errors, setErrors] = useState<Record<string,string>>({});
  const inFlight = useRef(new Set<string>());
  const [query, setQuery] = useState("");
  const [selectedCategory,setCategory]=useState(()=>taskEntryCategory(items,selectedId));
  const category=selectedCategory||'active';
  const [page, setPage] = useState(1);
  const selected = items.find((item) => item.id === selectedId && !item.archived);
  const {byInput,timeouts}=indexConversationTurns(selected?.messages??[],turns);
  // Opening a task from chat should reveal its category, not an unrelated empty tab.
  useEffect(() => { if(selected){setCategory(selected.taskState || 'history');setPage(1);setQuery('');} }, [selected?.id,selected?.taskState]);
  // Wait for the first page once. A refresh must not override an explicit tab choice.
  useEffect(()=>{if(!selectedCategory&&!selected)setCategory(taskEntryCategory(items));},[items,selectedCategory,selected]);
  const reviewUnread=items.filter(item=>!item.archived&&item.taskState==='review'&&item.unread).length;
  const found = items.filter((item) =>
    !item.archived && item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) && (item.taskState||'history')===category,
  );
  const pages = Math.max(1, Math.ceil(found.length / 10)),
    current = Math.min(page, pages);
  const draft = drafts[selectedId] || "";
  const ownInput=useRef<HTMLTextAreaElement>(null);
  const input=inline?.inputRef??ownInput;
  const draftState=useRef({id:selected?.id,draft});draftState.current={id:selected?.id,draft};
  const methodTarget:MethodTarget={
    taskId:selected?.id,draft,projectChat:!!inline,
    onDraft(next,expected){
      if(!selected||!input.current?.isConnected||draftState.current.id!==selected.id||draftState.current.draft!==expected
        ||input.current.disabled||inFlight.current.has(selected.id))
        return '对话或草稿有变化，请回到原对话核对。';
      onDraftChange(selected.id,next);
      setErrors(old=>({...old,[selected.id]:''}));
      requestAnimationFrame(()=>{if(draftState.current.id===selected.id)input.current?.focus();});
    },
  };
  const methods=useResultMethods(selected,methodTarget,selected?.taskState!=='active'&&
    !['interrupted','failed','partial','cancelled','needs_input','paused','prepared_local'].includes(selected?.outcome??''));
  const {scroll: messagesRef, onScroll,showStart} = useFollowLatest(selectedId, Boolean(selected));
  const openedAvailable=useRef('');
  useEffect(()=>{
    if(!availableContent){if(openedAvailable.current!==selectedId)openedAvailable.current='';return;}
    if(openedAvailable.current===selectedId)return;
    openedAvailable.current=selectedId;
    // A result link opens at the manuscript, not the bottom of its old chat.
    // Subsequent refreshes keep the reader's position instead of jumping back.
    showStart();
  },[selectedId,Boolean(availableContent)]);
  const list = <aside className="things-list">
        <header className="things-list-heading">
          <h2>对话</h2>
          {one}
          {onReadAll ? <TaskReadAllButton count={unreadCount} onReadAll={onReadAll}/> : null}
        </header>
        <div className="things-list-toolbar">
        <label className="things-search"><Search size={16} aria-hidden="true"/>
        <input
          type="search"
          aria-label="搜索对话记录"
          placeholder="搜索当前列表"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
        /></label>
        <nav className="task-category-tabs" aria-label="对话状态">{([['active','进行中'],['review','待确认'],['ended','已结束'],['history','历史对话']] as const).map(([id,label])=><button type="button" key={id} aria-pressed={category===id} onClick={()=>{setCategory(id);setPage(1);setQuery('');}}>{label}{id==='review'&&reviewUnread?<span className="task-review-dot" aria-label={`${reviewUnread} 个结果尚未查看`}/>:null}</button>)}</nav>
        </div>
        <div className="things-list-items">
          {found.slice((current - 1) * 10, current * 10).map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.title}
              aria-current={selectedId === item.id ? "true" : undefined}
              onClick={() => onSelect(item.id)}
            >
              <strong><span className="things-task-label">{item.title}</span>{item.unread?<span className="task-review-dot" aria-label="结果尚未查看"/>:null}</strong>
              <small>
                {item.taskState==='active'?'正在处理 · ':item.taskState==='review'||item.taskState==='ended'?`${item.outcome?transferStateLabel(item.outcome):'已结束'} · `:'历史对话 · '}{new Date(item.updatedAt).toLocaleDateString("zh-CN")}
              </small>
            </button>
          ))}
          {!found.length ? <p>{query?'已加载的当前列表中没有匹配记录。':category==='active'?'目前没有进行中的对话。':category==='review'?'没有待确认的结果。新结果和需要你确认的事项会显示在这里。':'这里暂时没有记录。'}</p> : null}
        </div>
        {pages > 1 || hasMore ? (
          <footer className="things-list-footer">
            <span className="things-loaded-count">已载入 {found.length} 项</span>
            {pages > 1 ? <nav className="things-pagination" aria-label="对话列表分页">
            <button
              type="button"
              aria-label="上一页对话"
              title="上一页"
              disabled={current === 1}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft size={14} aria-hidden="true"/>
            </button>
            <span>
              {current} / {pages}
            </span>
            <button
              type="button"
              aria-label="下一页对话"
              title="下一页"
              disabled={current === pages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight size={14} aria-hidden="true"/>
            </button>
            </nav> : null}
            {hasMore ? <button className="things-load-more" type="button" disabled={loadingMore} onClick={onMore}>
              {loadingMore ? "正在加载" : "加载更早"}
            </button> : null}
          </footer>
        ) : null}
      </aside>;
  const thread = <section className="things-thread" aria-label="对话内容">
        {selected ? (
          <>
            {!inline&&<header className="things-thread-header">
              <div className="things-thread-title"><h2 title={selected.title}>{selected.title}</h2></div>
              <div className="things-thread-actions">
              {fluid&&onCloseDetail?<button type="button" className="things-detail-return" aria-label="返回对话列表" title="收起对话详情" onClick={onCloseDetail}><ArrowLeft size={14} aria-hidden="true"/><span>对话列表</span></button>:null}
              {workbenchLabel?<button type="button" className="task-continue-button" onClick={() => onWorkbench(selected.id)}>
                {workbenchLabel}
              </button>:null}
              {onRemove?<ActionMenu label="更多对话操作"><MethodsButton target={methodTarget}/><button type="button" onClick={()=>{if(confirm('删除对话并停止待办？历史保留，可恢复；已发生的操作不会撤销。'))void onRemove(selected.id).catch(e=>setErrors(old=>({...old,[selected.id]:e.message})));}}>删除对话</button></ActionMenu>:null}
              </div>
            </header>}
            {taskNotice ? <div className="things-task-notice">{taskNotice}</div> : null}
            <div className="things-thread-messages" ref={messagesRef} onScroll={onScroll}>
              {availableContent}
              {selected.messagesLoaded === false ? (
                <p>正在打开…</p>
              ) : selected.messages.length ? (
                selected.messages.map((message, index) => {
                  const proposal=message.role==='assistant'&&message.id?renderLocalProposal?.(message.id):null;
                  // The panel's disclosure already contains the original text.
                  // Keep every other part of the message, including warnings.
                  const duplicate=message.id&&matchesTimeoutReceipt(message,timeouts.get(message.id));
                  const method=message.role==='assistant'&&message.id?methods.render(message.id):null;
                  if(duplicate&&message.id&&!proposal&&!method&&!message.attachments?.length&&!message.imageUrl&&!message.sources?.length&&
                    !message.knowledgeDiagnostics&&!message.attachmentWarning&&!message.handoffInstruction&&
                    !wordReplyIds?.includes(message.id))return null;
                  // A verified delivery replaces the plain-text fallback on this device.
                  const checkedCard=proposal&&message.id?.startsWith('execution_proposal_');
                  return (
                  <Fragment key={message.id || index}>
                  <article className={message.role}>
                    <small>{message.role === "user" ? "你" : "ONE"}</small>
                    {checkedCard||duplicate?null:message.role === "assistant" ? (
                      <div className="markdown-body things-assistant-markdown"><MessageMarkdown privateImagesOnly codeTools receiptId={message.id}>{message.content}</MessageMarkdown></div>
                    ) : (
                      <p>{message.originalContent??message.content}</p>
                    )}
                    {message.handoffInstruction ? <details className="task-original-message"><summary>本轮处理范围</summary><p>{message.handoffInstruction}</p></details> : null}
                    {privateImageUrl(message.imageUrl) ? <>{!hasInlineImage(message.content,message.imageUrl!) ? <ImagePreview src={message.imageUrl!} alt="ONE 生成的图片"/> : null}<a className="one-task-result-link" href={message.imageUrl} download>保存图片 ↗</a></> : null}
                    <MessageAttachments files={remainingResultAttachments(message.attachments,privateImageUrl(message.imageUrl))}/>
                    {message.role === "assistant" ? <MessageSources message={message}/> : null}
                    {message.role==='assistant'&&message.id?<>
                      {proposal}
                      {inline?.useReply&&message.content.trim()&&!message.id.startsWith('execution_')&&
                        <button type="button" className="project-use-reply" disabled={sending.includes(selected.id)}
                          aria-pressed={inline.replyId===message.id} title="先确认要做什么，再开始处理文件" aria-controls="one-project-send"
                          onClick={()=>{setErrors(old=>({...old,[selected.id]:''}));inline.useReply?.(message.id!,message.content)}}>
                          <ArrowDownRight size={14} aria-hidden/>{inline.replyId===message.id?'已选这条回复':'按这条回复做'}
                        </button>}
                      {wordReplyIds?.includes(message.id)&&<WordReplyDownload taskId={selected.id} messageId={message.id}/>}
                      {method}
                    </>:null}
                  </article>
                  {message.role==='user'&&message.id?<ConversationTurns turns={byInput.get(message.id)}/>:null}
                  </Fragment>
                  );
                })
              ) : !availableContent ? (
                inline?.empty || <p>此对话还没有消息。</p>
              ) : null}
            </div>
            {executionContent}
            {errors[selectedId] ? <p className="things-send-error" role="alert">{errors[selectedId]}</p> : null}
            {(
              <form
                className="things-compose"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!draft.trim() || inFlight.current.has(selected.id) || selected.messagesLoaded === false) return;
                  const id = selected.id,
                    original = draft;
                  const inputError=coordinatorInputFeedback(original);
                  if(inputError){setErrors(old=>({...old,[id]:inputError}));return;}
                  if(inline?.blocked||methods.handle?.(original,id,methodTarget))return;
                  inFlight.current.add(id);
                  setSending((old) => [...old, id]);
                  setErrors(old=>({...old,[id]:''}));
                  try {
                    await onSend(id, original);
                    onDraftChange(id, "", original);
                  } catch (e) {
                    setErrors(old=>({...old,[id]:e instanceof Error ? e.message : "发送未完成，草稿已保留"}));
                  } finally {
                    inFlight.current.delete(id);
                    setSending((old) => old.filter((item) => item !== id));
                  }
                }}
              >
                <MethodDraftContext.Provider value={methodTarget}>{inline?.extras}</MethodDraftContext.Provider>
                <textarea
                  ref={input}
                  rows={2}
                  data-multiline={draft.includes("\n")||undefined}
                  aria-label={inline?"给当前对话发消息":"继续对话"}
                  aria-invalid={Boolean(coordinatorInputFeedback(draft))||undefined}
                  aria-describedby={coordinatorInputHint(draft)?'one-task-input-length':undefined}
                  placeholder={inline?.replyId?"想做成什么？比如「整理成一份 Excel 表格」":inline?"告诉我，你想做什么":"继续对话…"}
                  value={draft}
                  disabled={sending.includes(selected.id) || selected.messagesLoaded === false}
                  onChange={(event) =>
                    onDraftChange(selected.id, event.target.value)
                  }
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                {coordinatorInputHint(draft)?<small id="one-task-input-length" className="hint" role={coordinatorInputFeedback(draft)?'status':undefined}>{coordinatorInputHint(draft)}</small>:null}
                <div className="things-compose-toolbar">
                <div className="things-compose-destination">{inline?.tools}{destinationPicker}</div>
                <div className="things-compose-actions">
                <button
                  id={inline?"one-project-send":"one-things-send"}
                  aria-label={inline?sending.includes(selected.id)?"正在发送":sendLabel:undefined} title={inline?sendLabel:undefined}
                  type="submit"
                  disabled={inline?.blocked || !draft.trim() || sending.includes(selected.id) || selected.messagesLoaded === false}
                >
                  {inline&&sendLabel==="发送"?<ArrowUp size={19} aria-hidden/>:sending.includes(selected.id) ? "正在发送…" : sendLabel}
                </button>
                {onExecuteDraft ? <button className="things-compose-execute" type="button" disabled={(!draft.trim()&&!inline?.prepareLocal)||executionDisabled||executionPreparing||sending.includes(selected.id)||selected.messagesLoaded===false} onClick={event=>{if(inline?.prepareLocal){inline.prepareLocal();return;}const inputError=coordinatorInputFeedback(draft);if(inputError){setErrors(old=>({...old,[selected.id]:inputError}));return;}setErrors(old=>({...old,[selected.id]:''}));void onExecuteDraft(selected.id,draft,event.currentTarget).catch(e=>setErrors(old=>({...old,[selected.id]:e instanceof Error?e.message:'执行未确认，草稿已保留'})));}}><Zap size={14} aria-hidden="true"/><span>{inline?.localLabel||"本机执行"}</span></button> : null}
                </div>
                </div>
              </form>
            )}
          </>
        ) : (
          <div className="things-thread-empty">选择一个对话，查看结果或继续聊。</div>
        )}
      </section>;
  if(inline)return thread;
  return <section className={`things-browser things-density${fluid?' is-fluid':''}${selected?' has-selection':''}`} aria-label="对话记录">
    {fluid?<FluidSplitWorkspace open={Boolean(selected)} detailKey={selectedId} primary={list} secondary={selected?thread:null} ratio={.34} primaryLabel="对话列表" secondaryLabel="对话详情" className="things-task-split"/>:<>{list}{thread}</>}
  </section>;
}
