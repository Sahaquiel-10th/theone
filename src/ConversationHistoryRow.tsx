import { useEffect, useState } from 'react';
import { Archive } from 'lucide-react';
import { ApiError } from './oneApi';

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
    <button type="button" onClick={onOpen}>
      <span>{title}</span>
      <small>{date}</small>
      {progress || error ? <strong role="status" style={{ fontSize: 12, fontWeight: 500 }}>{progress || error}</strong> : null}
    </button>
    <button type="button" aria-label={`${action}：${title}`} title={progress || action} disabled={loading || saving || Boolean(stage)} onClick={save}>
      <Archive size={14} />
    </button>
  </div>;
}
