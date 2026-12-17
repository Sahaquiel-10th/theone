import assert from 'node:assert/strict';
import test from 'node:test';
import {readyVisitorIds,transferVisitorFile,visitorFile,visitorTranscript,type VisitorRequest,type VisitorRun} from './visitorConversation';

function mock(fn:(path:string,options?:RequestInit)=>unknown):VisitorRequest {
  return async <T>(path:string,options?:RequestInit)=>fn(path,options) as T;
}
const file = (text='something')=>visitorFile(new File([text],'同名.txt',{type:'text/plain'}));

test('visitor batch distinguishes even same-named files, blocks partial sends and does not upload an empty replacement',async()=>{
  const calls:string[] = [];
  let count = 0;
  const request = mock((path,options)=>{
    calls.push((options?.method??'GET')+' '+path);
    if(path==='/uploads') return {attachment:{id:'item-'+ ++count}};
    if(options?.method==='PUT') return {uploadedBytes:2};
    if(path.endsWith('/complete')) return {ok:true};
    return {attachment:{id:path.split('/')[2],status:'ready'}};
  });
  const good = await transferVisitorFile(file('OK'),request);
  const empty = await transferVisitorFile(file(''),request);
  const next = await transferVisitorFile(file('AB'),request);
  assert.notEqual(good.key,empty.key);
  assert.equal(good.state,'ready');
  assert.equal(next.state,'ready');
  assert.match(empty.reason!,/空文件/);
  assert.equal(empty.action,'replace');
  assert.equal(readyVisitorIds([good,empty,next]),undefined);
  assert.equal(count,2);
  assert.deepEqual(readyVisitorIds([good,next]),['item-1','item-2']);
  await transferVisitorFile(good,request);
  assert.equal(calls.length,8);
});

test('lost visitor chunk receipt resumes at the server offset without uploading confirmed bytes again',async()=>{
  const calls:string[] = [];
  const request = mock((path,options)=>{
    calls.push((options?.method??'GET')+' '+path);
    if(path==='/uploads') return {attachment:{id:'resume'}};
    if(options?.method==='PUT') throw new Error('network');
    if(path.endsWith('/complete')) return {ok:true};
    return {attachment:{id:'resume',uploadedBytes:2,status:calls.length===3?'uploading':'ready'}};
  });
  const failed = await transferVisitorFile(file('OK'),request);
  assert.equal(failed.action,'retry');
  const good = await transferVisitorFile(failed,request);
  assert.equal(good.state,'ready');
  assert.deepEqual(calls,['POST /uploads','PUT /uploads/resume/chunks?offset=0','GET /uploads/resume','POST /uploads/resume/complete','GET /uploads/resume']);
});

test('visitor attachment checks are per-file and read-only after a lost result, rejecting mismatched IDs',async()=>{
  const calls:string[] = [];
  const request = mock((path,options)=>{
    calls.push((options?.method??'GET')+' '+path);
    if(calls.length===1) throw Error('network');
    return {attachment:{id:calls.length===2?'unrelated':'mine',status:'ready'}};
  });
  const lookup = await transferVisitorFile({...file(),id:'mine',state:'processing'},request);
  assert.equal(lookup.action,'check');
  const other = await transferVisitorFile(lookup,request);
  assert.equal(other.action,'check');
  assert.equal(readyVisitorIds([other]),undefined);
  const recovered = await transferVisitorFile(other,request);
  assert.deepEqual(readyVisitorIds([recovered]),['mine']);
  assert.deepEqual(calls,Array(3).fill('GET /uploads/mine'));
});

function run(n:number):VisitorRun {
  return {id:'private-'+n,operationId:'private-operation-'+n,content:'问题【'+n+'】',response:'回答【'+n+'】',status:'success',createdAt:'2026-12-17',
    artifacts:n===100?[{id:'secret',size:10,mimeType:'text/plain',name:'方案.txt'}]:[]};
}
const rows = Array.from({length:100},(_,i)=>run(100-i));
test('100 visitor questions download chronologically with draft and filenames, excluding private references and local file contents',async()=>{
  const pages:string[] = [];
  const result = await visitorTranscript(mock((path,options)=>{
    assert.equal(options?.method,undefined);
    pages.push(path);
    const start=(Number(path.split('=')[1])-1)*10;
    return {total:100,items:rows.slice(start,start+10)};
  }),'助理','未发送内容',[file('sensitive')]);
  assert.equal(pages.length,10);
  assert.equal(pages[9],'/session?page=10');
  assert.ok(result.indexOf('回答【1】')<result.indexOf('问题【100】'));
  assert.equal(result.match(/问题【/g)?.length,100);
  assert.match(result,/方案.txt/);
  assert.match(result,/未发送内容/);
  assert.match(result,/同名.txt/);
  assert.doesNotMatch(result,/private|secret|sensitive/);
});

test('a failed, duplicate, still running or changed page cannot be exported as a complete chat',async()=>{
  for(const body of [
      {total:11,items:[rows[0]]},
      {total:11,items:[]},
      {total:11,items:[{...rows[10],status:'running'}]},
      {total:12,items:rows.slice(10,12)},
      null,
  ]) {
    const request = mock(path=>{
      if(path==='/session?page=1') return {total:11,items:rows.slice(0,10)};
      if(!body) throw new Error('账号已变化');
      return body;
    });
    await assert.rejects(visitorTranscript(request,'助理','',[]));
  }
});
