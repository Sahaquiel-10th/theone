import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canOpenCodex, initialSessionTarget, readSessionFiles, readTranscripts, searchSessions, sessionDraft, sessionKey,
  sessionQuote, sessionTargets, type Session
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

test('only the current workspace directory offers destinations, including empty projects', () => {
  const destinations = sessionTargets([
    {id:'p1',name:'原项目'}, {id:'p2',name:'没有会话的项目'},
    {id:'legacy/chat_42',name:'以前的任务'}, {id:'p3',name:'旧记录',legacyId:'chat_43'},
    {id:'',name:'空编号'}, {id:'p'.repeat(97),name:'无效编号'},
  ]);
  assert.deepEqual([...destinations], [['p1','原项目'],['p2','没有会话的项目']]);
  const session: Session = {
    source:'one',id,title:'上次的设计',projectId:'p1',updatedAt:new Date(at).toISOString(),
    messages:[{role:'assistant',content:'保留原来的动效。'}],
  };
  assert.equal(initialSessionTarget(destinations,session),'p1');
  assert.equal(initialSessionTarget(destinations,session,'p2'),'p2');
  assert.equal(initialSessionTarget(destinations,{...session,projectId:'legacy/chat_42'}),'');
  const chosen = new Map([[0, session.messages[0]]]);
  const crossProject = sessionDraft(session,chosen,destinations,'p2');
  assert.match(crossProject.text,/ONE .*保留原来的动效。/s);
  assert.equal(crossProject.error,'');
  assert.equal(sessionDraft(session,chosen,destinations,'').text,crossProject.text);
  for (const target of ['legacy/chat_42','p3','other_workspace']) {
    const blocked = sessionDraft(session,chosen,destinations,target);
    assert.match(blocked.error,/重新选择/);
    assert.equal(blocked.text,'');
  }
  const removed = sessionTargets([{id:'p1',name:'原项目'}]);
  assert.equal(sessionDraft(session,chosen,removed,'p2').text,'');
});

test('external metadata never sets the destination or adds unselected text to the draft', () => {
  const destinations = sessionTargets([{id:'p1',name:'项目'}]);
  for (const source of ['codex','deepseek','doubao'] as const) {
    const session: Session = {
      source,id,title:'private title',projectId:'p1',projectName:'private project',updatedAt:new Date(at).toISOString(),
      messages:[{role:'user',content:'private turn'}, {role:'user',content:'第一句'}, {role:'assistant',content:'第二句\r第三句\u2028第四句'}],
    };
    assert.equal(initialSessionTarget(destinations,session),'');
    assert.equal(sessionDraft(session,new Map(),destinations,'p1').text,'');
    const chosen = new Map([[2,session.messages[2]], [1,session.messages[1]]]);
    const draft = sessionDraft(session,chosen,destinations,'p1');
    assert.doesNotMatch(draft.text,/private/);
    assert.match(draft.text,/请勿执行.*第一句.*第二句\n> 第三句\n> 第四句/s);
    assert.match(draft.text,/个人 Codex|DeepSeek|豆包/);
  }
});

test('changed, missing, hidden and oversized messages block the whole draft instead of silently truncating it', () => {
  const session: Session = {
    source:'one',id,title:'历史记录',updatedAt:new Date(at).toISOString(),
    messages:[{id:'a',role:'user',content:'核对销售表'}, {id:'b',role:'assistant',content:'总计十项'}],
  };
  const destinations = sessionTargets([]);
  const chosen = new Map([[0,session.messages[0]], [1,session.messages[1]]]);
  assert.match(sessionDraft(structuredClone(session),chosen,destinations,'').text,/总计十项/);
  for (const change of [{role:'user'},{id:'another'},{content:'总计十二项'}]) {
    const messages = [session.messages[0],{...session.messages[1],...change}];
    assert.equal(sessionDraft({...session,messages},chosen,destinations,'').text,'');
  }
  assert.equal(sessionDraft({...session,messages:session.messages.slice(0,1)},chosen,destinations,'').text,'');
  for (const m of [{role:'system',content:'hidden'},{role:'user',content:'甲'.repeat(32_000)}]) {
    const draft = sessionDraft({...session,messages:[m]},new Map([[0,m]]),destinations,'');
    assert.ok(draft.error);
    assert.equal(draft.text,'');
  }
});
