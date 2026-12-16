import { ApiError } from './oneApi';
import { coordinatorRequest } from './coordinatorTransport';

export type InitialTaskLinkState={opening:boolean;opened:boolean};

/** Models and coordinator state arrive independently. Do not consume a link
 * while the initial coordinator request is still deciding the routing mode. */
export function claimInitialTaskLink(state:InitialTaskLinkState,input:{modelsLoaded:boolean;demo:boolean;snapshotKnown:boolean}){
 if(state.opening||state.opened||!input.modelsLoaded||!input.demo&&!input.snapshotKnown)return false;
 state.opening=true;return true;
}
export function settleInitialTaskLink(state:InitialTaskLinkState,opened:boolean){state.opening=false;state.opened=opened;}

/** Viewing is a read, not a message, retry, resume or acknowledgement. The
 * actual detail reader also guards its cache against obsolete scope returns. */
export async function viewCoordinatorTask<T>(id:string|null,input:{isCurrent:()=>boolean;select:(id:string|null)=>void;load:(id:string)=>Promise<T>}):Promise<T|undefined>{
 if(!input.isCurrent())return;
 input.select(id);
 if(!id)return;
 const detail=await input.load(id);
 return input.isCurrent()?detail:undefined;
}

type HistoryRecord = { id: string; archived: boolean; updatedAt: string; messages: unknown[]; messagesLoaded?: boolean };
type ScopedRecord = HistoryRecord & { userId: string; workspaceId?: string; coordinatorMain?: boolean };
type TaskScope = { userId: string; workspaceId: string };
type Request = <T>(path: string, options?: RequestInit) => Promise<T>;

export type TaskLinkReview<T> =
  | { status: 'opening' | 'unavailable' | 'error'; id: string }
  | { status: 'archived'; id: string; conversation: T };

function matchesTask(row: ScopedRecord | undefined, id: string, scope: TaskScope) {
  return row?.id === id && !row.coordinatorMain && row.userId === scope.userId && row.workspaceId === scope.workspaceId;
}

/** The task endpoint hides archives. Read the owner-scoped conversation by ID
 * before changing views, even if an old summary is still on the screen. */
export async function readTaskLink<T extends ScopedRecord>(api: Request, id: string, scope: TaskScope):
  Promise<TaskLinkReview<T> | { status: 'active'; id: string; conversation: T } | null> {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(id)) return { status: 'unavailable', id };
  try {
    const { conversation } = await coordinatorRequest<{ conversation: T }>(api, '/api/conversations/' + encodeURIComponent(id));
    if (!matchesTask(conversation, id, scope)) return { status: 'unavailable', id };
    if (typeof conversation.archived !== 'boolean' || !Array.isArray(conversation.messages)) return { status: 'error', id };
    return { status: conversation.archived ? 'archived' : 'active', id, conversation };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'SESSION_CHANGED') return null;
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return { status: 'unavailable', id };
    return { status: 'error', id };
  }
}

export async function saveArchiveState<T extends ScopedRecord>(api: Request, row: T, scope: TaskScope) {
  const archived = !row.archived;
  const { conversation } = await coordinatorRequest<{ conversation: T }>(api, '/api/conversations/' + encodeURIComponent(row.id), {
    method: 'PATCH', body: JSON.stringify({ archived }),
  });
  if (!matchesTask(conversation, row.id, scope) || conversation.archived !== archived || !Array.isArray(conversation.messages)) {
    throw new Error('归档状态尚未确认，请刷新后核对。');
  }
  return conversation;
}

/** Coordinator-only rows need inserting as well as updating. */
export function rememberHistoryRecord<T extends HistoryRecord>(items: T[], record: T): T[] {
  return [{ ...record, messagesLoaded: true }, ...items.filter(item => item.id !== record.id)];
}

/** Fetching one tab must not discard the other tab's archive state. */
export function mergeHistoryPage<T extends HistoryRecord>(current: T[], summaries: T[], archived: boolean,
  retain: (item: T) => boolean, append = false): T[] {
  const previous = new Map(current.map(row => [row.id, row]));
  const byId = new Map(current.filter(row => append || row.archived !== archived || retain(row)).map(row => [row.id, row]));
  for (const summary of summaries) {
    const loaded = previous.get(summary.id);
    if (loaded && loaded.updatedAt > summary.updatedAt) byId.set(summary.id, loaded);
    else byId.set(summary.id, loaded?.messagesLoaded
      ? { ...summary, messages: loaded.messages, messagesLoaded: true }
      : { ...summary, messagesLoaded: false });
  }
  return [...byId.values()];
}

/** A background detail read may predate an archive or restore confirmation. */
export function coordinatorTaskConversation<T extends { id: string; archived?: boolean; messagesLoaded?: boolean; updatedAt?: string }>(
  conversation: T, details: Readonly<Record<string, { conversation: T }>>
): T {
  const current = details[conversation.id]?.conversation;
  if (!current || current.id !== conversation.id || conversation.archived || current.archived ||
    (conversation.messagesLoaded && conversation.updatedAt && current.updatedAt && conversation.updatedAt > current.updatedAt)) return conversation;
  return { ...current, messagesLoaded: true };
}
