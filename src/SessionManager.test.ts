import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import {createElement,type ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const css=registerHooks({load(url,context,next){
  return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,context);
}});
const {default:SessionManager}=await import('./SessionManager');
css.deregister();

test('project navigation remains visible even after a late introduction history response',()=>{
  // Exercise the actual shell condition, including the old-account case where
  // the assistant continues rendering the completed introduction off screen.
  const source=ts.createSourceFile('main.tsx',readFileSync(new URL('./main.tsx',import.meta.url),'utf8'),
    ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let expression:string|undefined;
  const visit=(node:ts.Node)=>{
    if(ts.isVariableDeclaration(node)&&node.name.getText(source)==='projectVisible')expression=node.initializer?.getText(source);
    ts.forEachChild(node,visit);
  };
  visit(source);
  assert.ok(expression);
  const visible=new Function('fluidEnabled','projects','curiousVisible','return ('+expression+')');
  for(const kind of ['sessions','all','history','project','chat','assistant']){
    const projects={enabled:true,page:{kind}};
    for(const history of [false,true])assert.equal(visible(true,projects,history),kind!=='assistant');
    assert.equal(visible(true,{...projects,enabled:false},true),false);
  }
});

const row={id:'one',title:'春季计划',updatedAt:'2026-12-28',messages:[{role:'user',content:'准备一份方案'}]};
function render(props:Partial<ComponentProps<typeof SessionManager>>={}){
  const unexpected=()=>assert.fail('displaying sessions should never open a chat or start a write');
  return renderToStaticMarkup(createElement(SessionManager,{
    sessions:[],onOpen:unexpected,onContinue:unexpected,onRetry:unexpected,...props,
  }));
}

test('an incomplete or failed search never claims the account is empty',()=>{
  const loading=render({loading:true,projectId:'elsewhere',sessions:[row]});
  assert.match(loading,/正在读取 ONE 会话/);
  assert.match(loading,/添加本机会话/);
  assert.doesNotMatch(loading,/没有找到匹配|在这里找到|春季计划/);
  const error=render({error:'读取中断'});
  assert.match(error,/role="alert"/);
  assert.match(error,/读取中断/);
  assert.match(error,/重新加载/);
  assert.doesNotMatch(error,/没有找到匹配|在这里找到/);
});

test('a request to copy from a specific ONE chat waits for that chat and never substitutes a recent one',()=>{
  for(const loading of [true,false]){
    const html=render({initialSessionId:'wanted',sessions:[row],loading});
    assert.doesNotMatch(html,/准备一份方案|春季计划|打开原对话/);
    assert.match(html,loading ? /正在读取 ONE 会话/ : /查看全部会话/);
  }
  const wanted={...row,id:'wanted',title:'指定会话',messages:[{role:'user',content:'本轮要带走的文字'}]};
  const html=render({initialSessionId:'wanted',sessions:[row,wanted],loading:true,targets:[{id:'p',name:'正式项目'}]});
  assert.match(html,/aria-current="true"[^]*?指定会话/);
  const preview=html.slice(html.indexOf('class="sm-preview"'));
  assert.match(preview,/本轮要带走的文字/);
  assert.doesNotMatch(preview,/准备一份方案/);
});

test('available ONE rows expose a direct open action even if later pages fail',()=>{
  const html=render({sessions:[row,{...row,id:'prev',title:'以前的话题',pastTopic:true}],error:'读取中断'});
  assert.match(html,/重新加载/);
  assert.match(html,/预览会话/);
  assert.match(html,/准备一份方案/);
  assert.match(html,/打开「春季计划」/);
  assert.doesNotMatch(html,/打开「以前的话题」/);
  const past=render({sessions:[{...row,pastTopic:true}]});
  assert.match(past,/勾选消息后可以在新对话中继续/);
  assert.doesNotMatch(past,/打开原对话|打开「春季计划」/);
});
