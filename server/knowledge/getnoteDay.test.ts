import assert from "node:assert/strict";
import test from "node:test";
import type { Database } from "../types.js";
import type { Store } from "../db.js";
import { ConnectorRegistry } from "../connectors/registry.js";
import { getnoteConnector } from "../connectors/getnote.js";
import { encryptCredential, knowledgeCredentialContext } from "./credentialCipher.js";
import { KnowledgeService, noteBinding } from "./knowledgeService.js";

const day = "2026-12-31";
const scope = {workspaceId: "home", userId: "author"};
const options = {day, recordingsOnly: true};
const filters = {created_from: day + "T00:00:00+08:00", created_to: "2027-01-01T00:00:00+08:00"};
const audio = {note_id: "1907975006118548200", classification: {note_type: "recorder_audio"},
  timestamps: {created_at: "2026-12-30T16:00:00Z"}, created_at: "2026-12-30 16:00:00"};
function page(notes: unknown[], cursor?: string) {
  return {meta: {capabilities: ["pagination.v1", "note.filters.v1"]}, data: {
    applied_filters: filters, notes, pagination: {has_more: cursor !== undefined, next_cursor: cursor}
  }};
}
function fixture() {
  const accounts = [{userId: "admin", workspaceId: "admin-space"}, scope];
  const db = {
    users: accounts.map(({userId}) => ({id: userId, enabled: true})),
    workspaces: accounts.map(({workspaceId}) => ({id: workspaceId, status: "active"})),
    workspaceMembers: accounts.map(a => ({...a, role: "owner"})),
    knowledgeConnections: accounts.map(({workspaceId}) => ({
      workspaceId, provider: "getnote", status: "connected", id: workspaceId + "-note", clientId: "shared-app",
      encryptedApiKey: encryptCredential("mock-" + workspaceId, knowledgeCredentialContext(workspaceId, "getnote", "api_key"))
    }))
  } as unknown as Database;
  const store = {read: async () => db, mutate: async (f: (db: Database) => void) => f(db)} as unknown as Store;
  return {db, store, service: new KnowledgeService(store)};
}

test("Beijing calendar day queries follow opaque cursors, exclude other dates and text notes, and read full transcript by string id", async t => {
  const {db, service} = fixture();
  const calls: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    calls.push(url);
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer mock-home");
    assert.equal(url.hostname, "openapi.biji.com");
    if (url.pathname.endsWith("/list")) {
      for (const [k,v] of Object.entries(filters)) assert.equal(url.searchParams.get(k), v);
      if (!url.searchParams.has("cursor")) return Response.json(page([], "A+B/="));
      assert.equal(url.searchParams.get("cursor"), "A+B/=");
      return Response.json(page([
        {...audio, note_id: "10", timestamps: {created_at: "2026-12-31T16:00:00Z"}},
        {...audio, note_id: "11", classification: {note_type: "plain_text"}, title: "伪装录音"},
        {...audio, note_id: "12", timestamps: {created_at: "2026-12-30T15:59:59Z"}},
        audio, audio,
        {note_id: "19", note_type: "meeting", created_at: "2026-12-31 23:59:59"}
      ]));
    }
    assert.equal(url.pathname, "/open/api/v1/resource/note/detail");
    const id = url.searchParams.get("id");
    return Response.json({data: {note: {note_id: id, content: "摘要", audio: {original: "原文" + id}}}});
  });
  const result = await service.recallNotes(scope, "把今天录的东西写个朋友圈", options);
  assert.equal(result.status, "partial");
  assert.match(result.failures[0].message, /排除无法核对日期/);
  assert.deepEqual(result.chunks.map(c => c.content), ["原文" + audio.note_id, "原文19"]);
  assert.equal(calls.length, 4);
  assert.doesNotMatch(JSON.stringify(db), /原文|摘要/);
});

test("only the current note owner can read, including when a connection changes between pages, detail and model handoff", async t => {
  const {service, store, db} = fixture();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    db.knowledgeConnections[1].status = "revoked";
    return Response.json(page([audio]));
  });
  for (const who of [{...scope, userId: "admin"}, {...scope, workspaceId: "admin-space"}]) {
    assert.equal((await service.recallNotes(who, "录音", options)).status, "not_connected");
    assert.equal((await service.recallNotes(who, "主题")).status, "not_connected");
  }
  const binding = noteBinding(db, scope)!;
  db.knowledgeConnections[1].credentialOwnerUserId = "admin";
  assert.equal((await service.recallNotes(scope, "录音", options)).status, "not_connected");
  db.knowledgeConnections[1].credentialOwnerUserId = undefined;
  const disabled = new KnowledgeService(store, new ConnectorRegistry([getnoteConnector], ["getnote"]));
  await assert.rejects(disabled.recallNotes(scope, "录音", options), /不可用/);
  await assert.rejects(service.recallNotes(scope, "录音", {...options, day:"2026-02-29"}), /日期/);
  assert.equal(calls, 0);
  await assert.rejects(service.recallNotes(scope, "录音", {...options, expectedBinding:binding}), /撤销/);
  assert.equal(calls, 1);
  db.knowledgeConnections[1].status = "connected";
  db.knowledgeConnections[1].encryptedApiKey = "replaced";
  await assert.rejects(service.recallNotes(scope, "录音", {...options, expectedBinding:binding}), /变更/);
  assert.equal(calls, 1);
});

test("missing grant, unverified discovery, cursor loops and mismatched details never widen to semantic recall", async t => {
  const {service} = fixture();
  const invalid = page([audio]);
  invalid.data.applied_filters = {...filters, created_from: "2026-11-01T00:00:00+08:00"};
  const responses = [
    {success:false, error:{message:"note.content.read private data"}},
    {data: page([audio]).data}, invalid, page([], "same"), page([], "same"),
    page([audio]), {data:{note:{note_id: "11", content:"private data"}}}
  ];
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(new URL(url).pathname);
    return Response.json(responses.shift());
  });
  for (let i = 0; i < 5; i++) {
    const result = await service.recallNotes(scope, "录音", options);
    assert.equal(result.status, "failed");
    assert.deepEqual(result.chunks, []);
    assert.doesNotMatch(JSON.stringify(result), /private data/);
    if (!i) assert.equal(result.failures[0].code, "PERMISSION_REQUIRED");
  }
  assert.equal(responses.length, 0);
  assert.ok(calls.every(path => !path.endsWith("/recall")));
});

test("distinguishes no matches from pending transcripts and bounded partial reads", async t => {
  const {service} = fixture();
  const responses = [
    page([]), page([{...audio, generation_status:"generating"}]),
    page([audio, {...audio, note_id: "12"}]), {data:{note:{note_id: audio.note_id, audio:{original:"长".repeat(24001)}}}}
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json(responses.shift()));
  assert.equal((await service.recallNotes(scope, "录音", options)).status, "no_match");
  const pending = await service.recallNotes(scope, "录音", options);
  assert.equal(pending.status, "partial");
  assert.match(pending.failures[0].message, /转写/);
  const result = await service.recallNotes(scope, "录音", {...options, topK: 1});
  assert.equal(result.status, "partial");
  assert.match(result.failures[0].message, /最近 1 条.*24000/);
  assert.equal(result.chunks[0].content.length, 24000);
  assert.equal(responses.length, 0);
});

test("a summary cannot masquerade as recording text, and disconnection after detail discards the response", async t => {
  const {service, db} = fixture();
  const responses = [page([audio]), {data:{note:{note_id: audio.note_id, content:"摘要"}}},
    page([audio]), {data:{note:{note_id: audio.note_id, audio:{transcript:"真实转写"}}}},
    page([audio]), {data:{note:{note_id: audio.note_id, audio:{original:"不可返回"}}}}];
  t.mock.method(globalThis, "fetch", async () => {
    const response = responses.shift();
    if (!responses.length) db.knowledgeConnections[1].status = "revoked";
    return Response.json(response);
  });
  const missing = await service.recallNotes(scope, "录音", options);
  assert.equal(missing.status, "partial");
  assert.deepEqual(missing.chunks, []);
  assert.match(missing.failures[0].message, /尚无转写/);
  const ready = await service.recallNotes(scope, "录音", options);
  assert.equal(ready.status, "used");
  assert.equal(ready.chunks[0].content, "真实转写");
  await assert.rejects(service.recallNotes(scope, "录音", options), /撤销/);
});

test("undated topical searches are limited to the personal note connector", async t => {
  const {service, db} = fixture();
  db.knowledgeConnections.push({...db.knowledgeConnections[1], id:"other", provider:"ima"});
  t.mock.method(globalThis, "fetch", async (url:string, init: RequestInit) => {
    assert.ok(url.endsWith("/resource/recall"));
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer mock-home");
    assert.deepEqual(JSON.parse(String(init.body)), {query:"用户需求", top_k:5});
    return Response.json({data:{results:[{note_id:"113",title:"笔记",content:"用户需求分析"}]}});
  });
  assert.equal((await service.recallNotes(scope, "用户需求")).chunks[0]?.content, "用户需求分析");
});

test('pending or failed transcription is never used as evidence even when a body is present',async t=>{
  const {service}=fixture();
  const responses=[
    page(['failed','initializing','attachment_processing','unknown','completed'].map((generation_status,i)=>
      ({...audio,note_id:String(i+11),generation_status}))),
    {data:{note:{note_id:'15',generation_status:'failed',audio:{original:'unusable'}}}}
  ];
  t.mock.method(globalThis,'fetch',async()=>Response.json(responses.shift()));
  const result=await service.recallNotes(scope,'今天录的东西',options);
  assert.equal(result.status,'partial');assert.deepEqual(result.chunks,[]);
  assert.match(result.failures[0].message,/生成失败/);
  assert.equal(responses.length,0);
});
