import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canOpenCodex, readSessionFiles, readTranscripts, searchSessions, sessionKey, sessionQuote, type Session
} from './sessionManagerData';

const id = '018ab222-1234-4321-8111-123456789abc';
const at = Date.parse('2026-11-17T15:11:11.111Z');
const rollout = (...entries: unknown[]) => [
  { type: 'session_meta', payload: {id, cwd: '/private/path', model_provider: 'private' } }, ...entries
].map(e => JSON.stringify(e)).join('\n');
const turn = (type: string, message: string) => ({ type: 'event_msg', payload: { type, message } });
const item = (role: string, text: string) => ({
  type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text }] }
});

test('personal Codex rolls up visible turns once, without paths, tool activity, configuration or reasoning', () => {
  const [s] = readTranscripts('codex', rollout(
    turn('user_message', '想一个新标题'), item('user', '想一个新标题'),
    turn('agent_reasoning', 'private'), turn('token_count', 'private'),
    item('developer', 'private'), item('system', 'private'),
    {type:'response_item', payload:{type:'function_call_output', output:'private'}},
    item('assistant', '又见立春'), turn('agent_message', '又见立春')
  ), at);
  assert.ok(s);
  assert.equal(s.title, '想一个新标题');
  assert.equal(s.id, id);
  assert.equal(s.messages.length, 2);
  assert.equal(s.messages[1].content, '又见立春');
  assert.doesNotMatch(JSON.stringify(s), /private/);
  assert.equal(canOpenCodex(s), true);
  for (const unsafe of ['123', id + '?message=run', '../../settings', 'new', id + '/add']) {
    assert.equal(canOpenCodex({ ...s, id: unsafe }), false);
  }
  const one = { ...s, source: 'one' as const };
  assert.equal(canOpenCodex(one), false);
  assert.notEqual(sessionKey(s), sessionKey(one));
});

test('legacy response items skip injected guidance and non-user roles', () => {
  const [s] = readTranscripts('codex', rollout(
    item('developer', 'private'),
    item('user', '# AGENTS.md instructions for /private'),
    item('user', '<environment_context>private</environment_context>'),
    item('user', '请继续'), item('assistant', '好的')
  ), at);
  assert.deepEqual(s?.messages.map(m => m.content), ['请继续','好的']);
  assert.equal(readTranscripts('codex', rollout(item('assistant', 'orphan')), at)[0], null);
  assert.equal(readTranscripts('codex', rollout(item('user','first'), {type:'session_meta',payload:{id:'other'}}), at)[0], null);
});

test('only selected file formats are read, and oversized, malformed and unreadable files are isolated', async () => {
  let unexpected = false;
  const never = (name:string, size:number) => ({ name, size, lastModified: at, text: async () => {
    unexpected = true;
    return '';
  }} as File);
  const files = [
    new File([rollout(turn('user_message', 'hello'))], 'rollout-ok.jsonl'),
    new File(['not-json'], 'rollout-bad.jsonl'),
    never('auth.json', 50), never('history.jsonl', 30), never('rollout-big.jsonl', 70 * 1024 * 1024)
  ];
  const result = await readSessionFiles({source:'codex',files,directory:true});
  assert.equal(unexpected,false);
  assert.equal(result.sessions.length,1);
  assert.equal(result.skipped,1);
  assert.equal(result.oversized,1);
  assert.equal(result.sessions[0].messages[0].content,'hello');
});

test('DeepSeek follows the selected answer branch without hidden thoughts, attachments or sibling drafts', () => {
  const chat = {
    id, title:'宣传目标', inserted_at:'2026-10-01T04:00:00.000Z',
    mapping:{
      root:{children:['1']},
      1:{parent:'root', children:['2','3'], message:{fragments:[
        {type:'REQUEST', content:'想宣传什么？'}, {type:'FILE',content:'private'}
      ]}},
      2:{parent:'1',message:{fragments:[{type:'THINK',content:'private'},{type:'RESPONSE',content:'小店'}]}},
      3:{parent:'1',message:{fragments:[{type:'RESPONSE',content:'新品'}]}}
    },
  };
  const [a,b] = readTranscripts('deepseek', JSON.stringify([{...chat,current_node:'2'},chat]), at);
  assert.deepEqual(a?.messages.map(m => m.content), ['想宣传什么？','小店']);
  assert.equal(a?.updatedAt, chat.inserted_at);
  assert.deepEqual(b?.messages.map(m => m.content), ['想宣传什么？','新品']);
  assert.doesNotMatch(JSON.stringify([a,b]), /private/);
  assert.equal(readTranscripts('deepseek', JSON.stringify({mapping:{root:{children:['root']}}}),at)[0],null);
});

test('DeepSeek message exports and unknown records can coexist', async () => {
  const file = new File([JSON.stringify({conversations:[
    {id,messages:[{role:'user',content:'风格'},{role:'system',content:'private'},{role:'assistant',content:'简洁'}]},
    {id:'empty',messages:[]}
  ]})],'conversations.json');
  const result = await readSessionFiles({source:'deepseek',files:[file],directory:false});
  assert.equal(result.skipped,1);
  assert.deepEqual(result.sessions[0].messages.map(m=>m.content),['风格','简洁']);
});

test('project, source and transcript filters respect scope, Codex execution stays distinct from personal history', () => {
  const one: Session = {
    source:'one',id,projectId:'p1',projectName:'项目一',title:'春季活动',updatedAt:new Date(at).toISOString(),
    codex:true,messages:[{role:'tool',content:'private'},{role:'assistant',content:'这是出行计划。'.repeat(40) + 'Cafe'}, {role:'user',content:'换个思路。'}]
  };
  const local: Session = {source:'codex',id, title:'个人',updatedAt:new Date(at+500).toISOString(),messages:[{role:'user',content:'Cafe'}]};
  const sessions = [one,local];
  assert.equal(searchSessions(sessions,'all','','')[0].session,local);
  assert.equal(searchSessions(sessions,'one','','项目一')[0].session,one);
  assert.equal(searchSessions(sessions,'all','p1','春季').length,1);
  assert.equal(searchSessions(sessions,'codex','p1','Cafe').length,0);
  assert.equal(searchSessions(sessions,'managed','','')[0].session,one);
  assert.equal(searchSessions(sessions,'all','','private').length,0);
  const [hit] = searchSessions(sessions,'all','p1',' CAFE ');
  assert.deepEqual(hit.matches,[1]);
  assert.match(hit.snippet,/Cafe/);
  const quote = sessionQuote('one',[one.messages[0],one.messages[2]]);
  assert.match(quote,/换个思路/);
  assert.doesNotMatch(quote,/private|Cafe|春季活动/);
  assert.equal(sessionQuote('one',[]),'');
});

test('transitional Codex transcripts retain the visible role lacking events without exposing the IDE envelope', () => {
  const [s] = readTranscripts('codex', rollout(
    turn('user_message', '<environment_context>hidden</environment_context>'),
    turn('user_message', '# Context from my IDE\nprivate path\n## My request for Codex:\n这周的进展'),
    item('user', '这周的进展'), item('assistant', '调研已完成')
  ), at);
  assert.deepEqual(s?.messages.map(m => m.content), ['这周的进展','调研已完成']);
});
