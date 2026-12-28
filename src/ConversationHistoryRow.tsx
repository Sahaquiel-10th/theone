import { useEffect, useState } from 'react';
import { Archive } from 'lucide-react';
import {useResultMethods} from './PersonalMethods';
import { ApiError } from './oneApi';
import { SettingsDialog } from './SettingsControls';
import { MessageMarkdown, ImagePreview, hasInlineImage } from './MessageMarkdown';
import { MessageAttachments } from './MessageAttachments';
import { privateImageUrl } from './coordinatorMessage';
import type { TaskLinkReview } from './coordinatorTaskView';
import type { MessageAttachment } from './preview/dispatchPreviewState';

type HistoryActivity = {
  running: boolean;
  queued: number;
  reconciling?: boolean;
  localPrepared?: boolean;
  state?: string;
  paused?: boolean;
};

function progressText(meta?: HistoryActivity, localRunning?: boolean) {
  if (meta?.reconciling || meta?.state === 'reconciling') return '正在核对交付';
  if (meta?.running || localRunning) return '正在处理';
  if (meta?.state === 'waiting') return '等待前一项结果';
  if (meta?.localPrepared || meta?.state === 'prepared_local') return '等待本机执行';
  if (meta?.queued) return meta.paused ? '队列已暂停' : '排队中';
}

export function ConversationHistoryRow({ title, date, active, archived, loading, meta, localRunning, onOpen, onArchive }: {
  title: string;
  date: string;
  active: boolean;
  archived: boolean;
  loading: boolean;
  meta?: HistoryActivity;
  localRunning: boolean;
  onOpen: () => void;
  onArchive: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const stage = archived ? undefined : progressText(meta, localRunning);
  const action = archived ? '取消归档' : '归档';
  const progress = stage && stage + '，结束后可归档。查看进度 →';
  useEffect(() => { setError(''); }, [stage, archived]);
  async function save() {
    setSaving(true);
    setError('');
    try {
      await onArchive();
    } catch (e) {
      // The worker can start between the last state poll and the PATCH.
      setError(e instanceof ApiError && e.code === 'CHAT_CONVERSATION_BUSY'
        ? '任务还没结束，未归档。查看进度 →'
        : '暂时无法确认' + action + '结果，请刷新后再核对。');
    } finally {
      setSaving(false);
    }
  }
  return <div className={`one-history-row ${active ? 'active' : ''}`}>
    <button type="button" onClick={onOpen} disabled={saving} title={archived ? "只读查看已归档的记录" : undefined}>
      <span>{title}</span>
      <small>{archived ? "已归档 · " : ""}{date}</small>
      {progress || error ? <strong role="status" style={{ fontSize: 12, fontWeight: 500 }}>{progress || error}</strong> : null}
    </button>
    <button type="button" aria-label={`${action}：${title}`} title={progress || action} disabled={loading || saving || Boolean(stage)} onClick={save}>
      <Archive size={14} />
    </button>
  </div>;
}

type ArchivePreview = {
  title: string;
  messages: { id?: string; role: string; content: string; imageUrl?: string; attachments?: MessageAttachment[] }[];
};

/** A historical read never mounts a live task composer or task controls. */
export function TaskLinkDialog({ review, onClose, onRetry, onHistory, onRestore }: {
  review: TaskLinkReview<ArchivePreview>;
  onClose: () => void;
  onRetry: () => void;
  onHistory: () => void;
  onRestore: () => Promise<void>;
}) {
  const [restore, setRestore] = useState<'idle' | 'saving' | 'done' | 'unknown'>('idle');
  const methods=useResultMethods(review.status==='archived'?{id:review.id,messages:review.conversation.messages}:undefined);
  if (review.status === 'opening') return <SettingsDialog title="正在打开任务…" onClose={onClose}>
    <p role="status">正在读取原记录。关闭后会留在当前页面。</p>
  </SettingsDialog>;
  if (review.status !== 'archived') {
    const unavailable = review.status === 'unavailable';
    return <SettingsDialog title={unavailable ? '找不到这条任务' : '暂时没能读取任务'} onClose={onClose}>
      <p role="status">{unavailable
        ? '当前账号或工作空间下没有可查看的记录。请核对登录账号，或从任务记录查找。'
        : '请检查网络后重新查看。原任务不会重新执行。'}</p>
      {!unavailable && <button type="button" className="primary" onClick={onRetry}>重新查看</button>}{' '}
      <button type="button" className="secondary" onClick={onHistory}>查看任务记录</button>
    </SettingsDialog>;
  }
  const messages = review.conversation.messages.filter(m => m.role === 'user' || m.role === 'assistant');
  async function restoreTask() {
    setRestore('saving');
    try { await onRestore(); setRestore('done'); }
    catch { setRestore('unknown'); }
  }
  return <SettingsDialog eyebrow={restore === 'done' ? '已取消归档' : '已归档 · 只读查看'} title={review.conversation.title} onClose={onClose}>
    <p role="status">{restore === 'done' ? '已放回任务记录。可以打开原任务继续。' : restore === 'unknown'
      ? '还不能确认是否取消归档，请重新查看原任务核对。' : '可以在这里查看原消息和附件。如需继续，请先取消归档。'}</p>
    {restore === 'done' || restore === 'unknown'
      ? <button type="button" className="primary" onClick={onRetry}>{restore === 'done' ? '打开原任务' : '重新查看'}</button>
      : <button type="button" className="secondary" disabled={restore === 'saving'} onClick={restoreTask}>{restore === 'saving' ? '正在取消归档…' : '取消归档'}</button>}
    {!messages.length && <p>这条记录还没有可查看的消息。</p>}
    {messages.map((message, index) => {
      const image = privateImageUrl(message.imageUrl);
      return <article key={message.id || index} style={{ marginTop: 20, overflowWrap: 'anywhere' }}>
        <strong>{message.role === 'user' ? '你' : 'ONE'}</strong>
        {message.role === 'user' ? <p style={{ whiteSpace: 'pre-wrap' }}>{message.content}</p>
          : <div className="markdown-body"><MessageMarkdown receiptId={message.id} privateImagesOnly>{message.content}</MessageMarkdown></div>}
        {image && !hasInlineImage(message.content, image) && <ImagePreview src={image} alt="ONE 生成的图片"/>}
        <MessageAttachments files={message.attachments}/>
        {message.role==='assistant'?methods.render(message.id):null}
      </article>;
    })}
  </SettingsDialog>;
}
