import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { ApiError } from './oneApi';
import { claimInitialTaskLink, settleInitialTaskLink, viewCoordinatorTask, coordinatorTaskConversation,
  mergeHistoryPage, rememberHistoryRecord, readTaskLink, saveArchiveState, type TaskLinkReview } from './coordinatorTaskView';
import {coordinatorDetailRefreshPlan,coordinatorDetailVersion,type CoordinatorDetailVersion} from './coordinatorDetailRefresh';

test('a task URL waits when models arrive before the coordinator snapshot and is consumed only after routing',()=>{
 const state={opening:false,opened:false};
 assert.equal(claimInitialTaskLink(state,{modelsLoaded:false,demo:false,snapshotKnown:false}),false);
 assert.equal(claimInitialTaskLink(state,{modelsLoaded:true,demo:false,snapshotKnown:false}),false);
 assert.deepEqual(state,{opening:false,opened:false});
 assert.equal(claimInitialTaskLink(state,{modelsLoaded:true,demo:false,snapshotKnown:true}),true);
 assert.equal(claimInitialTaskLink(state,{modelsLoaded:true,demo:false,snapshotKnown:true}),false,'a re-render cannot route the same link twice');
 settleInitialTaskLink(state,false);
 assert.equal(claimInitialTaskLink(state,{modelsLoaded:true,demo:false,snapshotKnown:true}),true,'an unsuccessful open does not consume the link');
 settleInitialTaskLink(state,true);
 assert.equal(claimInitialTaskLink(state,{modelsLoaded:true,demo:false,snapshotKnown:true}),false);
 // snapshotKnown also covers a server-confirmed disabled coordinator: legacy
 // routing remains valid; a local demo does not require a production snapshot.
 assert.equal(claimInitialTaskLink({opening:false,opened:false},{modelsLoaded:true,demo:true,snapshotKnown:false}),true);
});

test('viewing a terminal task without notices loads jobs and recovery and keeps later readback changes fresh without writes',async()=>{
 const task={id:'terminal-link',updatedAt:'v1',running:false,queued:0};
 let selected:string|null=null,reads=0;
 let server={conversation:{updatedAt:'v1',messages:[{id:'first',content:'原要求'}]},jobs:[{notionReceipt:{state:'uncertain'}}],recovery:{kind:'reconciling'}};
 const details:Record<string,typeof server>={},loadedVersions=new Map<string,CoordinatorDetailVersion>();
 const requests:{method:string;path:string}[]=[];
 const load=async(id:string)=>{requests.push({method:'GET',path:`/api/coordinator/tasks/${id}`});reads++;const detail=structuredClone(server);details[id]=detail;loadedVersions.set(id,coordinatorDetailVersion(id,[task],[]));return detail;};
 const input={isCurrent:()=>true,select:(id:string|null)=>{selected=id;},load};
 assert.deepEqual(coordinatorDetailRefreshPlan({selected,tasks:[task],notices:[],details,loadedVersions}),[],'unviewed stable terminal siblings remain quiet');
 const opened=await viewCoordinatorTask(task.id,input);
 assert.equal(opened?.jobs.length,1);assert.equal(opened?.recovery.kind,'reconciling');assert.equal(selected,task.id);
 server={conversation:{updatedAt:'v1',messages:[{id:'first',content:'原要求'},{id:'saved',content:'保存已核对'}]},jobs:[{notionReceipt:{state:'verified'}}],recovery:{kind:'none'}};
 for(const {id} of coordinatorDetailRefreshPlan({selected,tasks:[task],notices:[],details,loadedVersions}))await load(id);
 assert.equal(details[task.id].jobs[0].notionReceipt.state,'verified');assert.equal(details[task.id].recovery.kind,'none');assert.equal(details[task.id].conversation.messages.length,2);
 await viewCoordinatorTask(null,input);
 assert.equal(selected,null);assert.equal(reads,2,'closing does not read or acknowledge again');
 assert.deepEqual(coordinatorDetailRefreshPlan({selected,tasks:[task],notices:[],details,loadedVersions}),[],'closed terminal task no longer polls');
 assert.ok(requests.every(request=>request.method==='GET'));assert.equal(requests.length,2,'no message/retry/resume/acknowledgement POST exists in viewing');
});

test('an obsolete account/workspace view does not select or deliver a late detail',async()=>{
 let current=true,selected:string|null=null,release!:(detail:{id:string})=>void;
 const read=new Promise<{id:string}>(resolve=>{release=resolve;});
 const view=viewCoordinatorTask('old-task',{isCurrent:()=>current,select:id=>{selected=id;},load:()=>read});
 assert.equal(selected,'old-task');current=false;selected=null;release({id:'private-old-task'});
 assert.equal(await view,undefined);assert.equal(selected,null);
 let reads=0;
 assert.equal(await viewCoordinatorTask('another-old-task',{isCurrent:()=>false,select:()=>assert.fail('old scope must not select'),load:async()=>{reads++;return {};}}),undefined);
 assert.equal(reads,0);
});

test('a linked task outside the list page uses refreshed details instead of its cached first message',()=>{
 const cached={id:'older-task',messages:[{id:'input',content:'原要求'}],messagesLoaded:true};
 const latest={...cached,messages:[...cached.messages,{id:'result',content:'保存已核对'}]};
 assert.equal(coordinatorTaskConversation(cached,{}),cached);
 assert.deepEqual(coordinatorTaskConversation(cached,{'older-task':{conversation:latest}}).messages,latest.messages);
 assert.equal(coordinatorTaskConversation(cached,{'foreign-task':{conversation:{...latest,id:'foreign-task'}}}),cached);
});

const owner = { userId: 'user', workspaceId: 'space' };
const task = (id: string, archived = false, updatedAt = 'v1') => ({
  ...owner, id, archived, updatedAt, messages: [{ id: 'initial', content: '原要求' }], messagesLoaded: true,
});
type RecordRow = ReturnType<typeof task>;
const respond = (conversation: RecordRow) => async <T>() => ({ conversation }) as T;

test('a link never exposes another account, workspace, task or the main conversation', async () => {
  for (const extra of [{ workspaceId: 'foreign' }, { userId: 'foreign' }, { id: 'other' }, { coordinatorMain: true }]) {
    const record = { ...task('target'), ...extra };
    assert.deepEqual(await readTaskLink(respond(record), 'target', owner), { status: 'unavailable', id: 'target' });
    await assert.rejects(saveArchiveState(respond({ ...record, archived: true }), task('target'), owner));
  }
  assert.deepEqual(await readTaskLink(async () => assert.fail(), '../target', owner), { status: 'unavailable', id: '../target' });
  assert.equal(await readTaskLink(async () => { throw new ApiError('changed', undefined, 409, 'SESSION_CHANGED'); }, 'old', owner), null);
  await assert.rejects(saveArchiveState(respond(task('target')), task('target'), owner), /归档状态尚未确认/);
});

test('history keeps authoritative archive state through refresh, restore, stale detail and page boundaries', () => {
  const active = task('target'), archived = task('target', true, 'v2'), restored = task('target', false, 'v3');
  let rows = rememberHistoryRecord([task('sibling')], archived);
  const detail = { target: { conversation: active } };
  const ids = (state: boolean) => rows.map(row => coordinatorTaskConversation(row, detail)).filter(row => row.archived === state).map(row => row.id);
  assert.deepEqual(ids(true), ['target']);
  assert.deepEqual(ids(false), ['sibling']);
  rows = mergeHistoryPage(rows, [{ ...archived, messages: [], messagesLoaded: false }], true, () => false);
  assert.deepEqual(ids(true), ['target']);
  assert.deepEqual(rows.find(row => row.id === 'target')?.messages, archived.messages);
  rows = mergeHistoryPage(rows, [active, task('sibling')], false, () => false);
  assert.deepEqual(ids(true), ['target'], 'an older summary cannot resurrect the archived row');
  rows = rememberHistoryRecord(rows, restored);
  assert.deepEqual(ids(true), []);
  assert.deepEqual(ids(false), ['target', 'sibling']);
  rows = mergeHistoryPage(rows, [task('sibling')], false, item => item.id === 'target');
  rows = mergeHistoryPage(rows, [restored, task('older')], false, () => false, true);
  assert.deepEqual(ids(false), ['target', 'sibling', 'older']);
  assert.equal(coordinatorTaskConversation(restored, { target: { conversation: archived } }).updatedAt, 'v3');
  assert.equal(coordinatorTaskConversation(restored, { target: { conversation: task('wrong') } }).id, 'target');
});

// Mount the actual navigation and archive callbacks. Missing draft mutators are
// deliberate: selecting or reading a task must not touch either composer.
const source = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
const handlers = source.slice(source.indexOf('  async function openConversation('), source.indexOf('  async function openExecution('))
  + source.slice(source.indexOf('  async function archiveConversation('), source.indexOf('  async function deleteConversation('));
const body = ts.transpileModule(handlers, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const mount = new Function('context', 'with(context){' + body + ';return { openLinkedTask, closeTaskReview, archiveConversation };}') as (context: object) => {
  openLinkedTask: (id: string) => Promise<boolean>; closeTaskReview: () => void; archiveConversation: (record: RecordRow) => Promise<void>;
};

function historyFixture(api: (url: string, options: RequestInit) => Promise<unknown>) {
  const state = { feedback: null as { archived: boolean } | null, rows: [] as RecordRow[], selected: 'side-task', review: null as TaskLinkReview<RecordRow> | null, layer: 'history' };
  const context = {
    fluidEnabled: true,
    projects: {
      enabled: true, index: { chats: new Map<string, RecordRow>() }, refreshes: 0,
      open(id: string) { state.selected = id; state.layer = 'project'; },
      refresh() { this.refreshes++; },
    },
    api, historyOwner: owner, taskLinkRequest: { current: null }, historyPageRequest: { current: 0 },
    readTaskLink, rememberHistoryRecord, saveArchiveState, window: { setTimeout, clearTimeout },
    conversations: [task('cached')], demo: { enabled: false }, preview: { enabled: true }, industryPageRef: { current: { open: false } },
    setArchiveFeedback: (feedback: typeof state.feedback) => { state.feedback = feedback; },
    setTaskReview: (review: typeof state.review) => { state.review = review; },
    setConversations: (update: (rows: RecordRow[]) => RecordRow[]) => { state.rows = update(state.rows); },
    workLayer:'history', leaveIndustryPage() {}, selectThing: (id: string) => { state.selected = id; }, setThingId: (update: (id: string) => string) => { state.selected = update(state.selected); },
    setWorkLayer: (layer: string) => { state.layer = layer; }, setTaskScope() {}, setSelectedExecutionId() {}, setView() {}, setActivityExpanded() {}, setHistoryOpen() {},
    coordinator: { enabled: true, state: { boundTask: 'unrelated' }, async refresh() {} },
  };
  return { ...mount(context), state, context };
}

test('actual link handler opens an off-page ID, reads a stale active row as an archive, and stays put on failure', async () => {
  const reads: string[] = [];
  const f = historyFixture(async (path, options) => {
    assert.equal(options.method ?? 'GET', 'GET');
    reads.push(path);
    const id = path.split('/').at(-1)!;
    if (id === 'missing') throw new ApiError('找不到', undefined, 404);
    if (id === 'offline') throw new Error('offline');
    return { conversation: task(id, id === 'cached') };
  });
  const status = () => f.state.review?.status;
  assert.equal(await f.openLinkedTask('cached'), true);
  assert.equal(status(), 'archived');
  assert.equal(f.state.selected, 'side-task');
  assert.equal(f.state.layer, 'history');
  assert.equal(await f.openLinkedTask('missing'), false);
  assert.equal(status(), 'unavailable');
  assert.equal(await f.openLinkedTask('offline'), false);
  assert.equal(status(), 'error');
  assert.equal(f.state.selected, 'side-task');
  assert.equal(await f.openLinkedTask('off-page'), true);
  assert.equal(f.state.selected, 'off-page');
  assert.equal(f.state.layer, 'things');
  assert.equal(f.state.review, null);
  assert.deepEqual(f.state.rows.map(item => item.id), ['off-page', 'cached']);
  assert.deepEqual(reads, ['cached', 'missing', 'offline', 'off-page'].map(id => '/api/conversations/' + id));
});

test('a linked project chat opens in its own workspace and refreshes the directory after archive', async () => {
  const f = historyFixture(async (_, options) => ({ conversation: task('in-project', options.method === 'PATCH') }));
  f.context.projects.index.chats.set('in-project', task('in-project'));
  assert.equal(await f.openLinkedTask('in-project'), true);
  assert.equal(f.state.selected, 'in-project');
  assert.equal(f.state.layer, 'project');
  await f.archiveConversation(task('in-project'));
  assert.equal(f.state.selected, '');
  assert.equal(f.context.projects.refreshes, 1);
});

test('closing a slow read or opening a different task prevents late navigation', async () => {
  for (const cancel of [true, false]) {
    let finish!: () => void;
    const f = historyFixture(async path => {
      if (path.endsWith('/slow')) await new Promise<void>(resolve => { finish = resolve; });
      return { conversation: task(path.split('/').at(-1)!) };
    });
    const slow = f.openLinkedTask('slow');
    if (cancel) f.closeTaskReview();
    else await f.openLinkedTask('later');
    finish();
    assert.equal(await slow, false);
    assert.equal(f.state.selected, cancel ? 'side-task' : 'later');
    assert.equal(f.state.rows.some(row => row.id === 'slow'), false);
  }
});

test('archive and restore immediately move a coordinator-only task, without running it or disturbing a sibling', async () => {
  const writes: boolean[] = [];
  const f = historyFixture(async (path, options) => {
    assert.equal(path, '/api/conversations/target');
    assert.equal(options.method, 'PATCH');
    const { archived } = JSON.parse(String(options.body));
    writes.push(archived);
    return { conversation: task('target', archived) };
  });
  await f.archiveConversation(task('target'));
  assert.deepEqual(f.state.rows, [task('target', true)]);
  assert.equal(f.state.feedback?.archived, true);
  await f.archiveConversation(f.state.rows[0]);
  assert.deepEqual(f.state.rows, [task('target')]);
  assert.equal(f.state.feedback?.archived, false);
  assert.equal(f.state.selected, 'side-task');
  assert.deepEqual(writes, [true, false]);
  assert.equal(f.context.historyPageRequest.current, 2);
});

test('a late title read cannot reopen a task after its archive has been confirmed', async () => {
  let finish!: () => void;
  const f = historyFixture(async (_, options) => {
    if (options.method === 'PATCH') return { conversation: task('target', true, 'v2') };
    await new Promise<void>(resolve => { finish = resolve; });
    return { conversation: task('target') };
  });
  const opening = f.openLinkedTask('target');
  await f.archiveConversation(task('target'));
  finish();
  assert.equal(await opening, false);
  assert.equal(f.state.selected, 'side-task');
  assert.deepEqual(f.state.rows, [task('target', true, 'v2')]);
});
