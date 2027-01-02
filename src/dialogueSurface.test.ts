import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {ComposerAdd} from './ComposerMenu';
import {ProjectConversationMode,ProjectExecutionHint} from './ProjectConversationMode';
import {ConversationTurns} from './ConversationTurn';

test('only the selected mode is shown when collapsed, with no executor in the selector',()=>{
  for(const value of ['chat','codex'] as const){
    const html=render(h(ProjectConversationMode,{value,disabled:false,onChange(){}}));
    const visible=html.split('popover=')[0];
    assert.match(visible,value==='chat'?/聊天形态，切换形态/:/工作形态，切换形态/);
    assert.doesNotMatch(visible,value==='chat'?/工作形态/:/聊天形态/);
    assert.doesNotMatch(html,/Codex|仅讨论/);
    assert.match(html,/hidden=""/);
    assert.equal(html.match(/aria-pressed="true"/g)?.length,1);
  }
});

test('plus groups file input and Skills, folder errors still have a direct action',()=>{
  const html=render(h(ComposerAdd,{onFiles(){},onSkills(){},uploading:false,accept:'.txt'}));
  assert.match(html,/aria-label="添加附件和工具"/);
  assert.doesNotMatch(html.split('popover=')[0],/选择 Skills|type="file"/);
  assert.match(html,/选择 Skills/);
  assert.match(html,/type="file"[^>]+accept=".txt"/);
  const hint=render(h(ProjectExecutionHint,{gate:{label:'请选择文件夹',action:'folder'},onAction(){}}));
  assert.match(hint,/role="status".*请选择文件夹.*<button.*项目文件夹/);
});

test('one native disclosure per turn, without hiding stop or workflow actions',()=>{
  const turn={id:'e1',inputMessageId:'i',state:'running',tools:['Codex'],execution:h('div',null,'处理中 · Codex')};
  const html=render(h(ConversationTurns,{turns:[turn]}));
  assert.equal(html.match(/Codex/g)?.length,1);
  assert.doesNotMatch(html,/one-turn-head/);
  const withStop=render(h(ConversationTurns,{turns:[{...turn,onStop:async()=>{}}]}));
  assert.match(withStop,/停止本次处理/);
  const withProgress=render(h(ConversationTurns,{turns:[{...turn,progress:{completed:['已读取'],pending:['核对文件']}}]}));
  assert.match(withProgress,/核对文件/);
});
