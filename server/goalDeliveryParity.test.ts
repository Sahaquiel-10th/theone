import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {dispatchFixture, evalScope as scope, evalAnswer as answer} from '../scripts/eval/dispatchFixture.js';
import {CoordinatorService} from './coordinatorService.js';
import {ownedArtifactResults} from './artifactLinks.js';
import type {OfficialFeatureRecord, OfficialFeatureValues} from './officialFeatures.js';

const foreign = {workspaceId:'foreign-workspace',userId:'foreign-user'};
const key = async () => {};
const scenario = '门店配送抽检';
const featureId = 'store-review';
const goal = '只用本条材料，不联网、不查知识库、不外发。请把门店配送抽检做成一份可打开的 HTML 网页，保留实际值、目标和下一步。不要 Word。';
const facts = '北岸店本周准时率 88%，目标 95%，周五复核。';
function feature(id:string, name:string, userId=scope.userId): OfficialFeatureRecord {
  const values:OfficialFeatureValues = {
    name,description:'按本轮资料交付一页复盘',author:'ONE',integration:'question_answer',
    instructions:'PRIVATE_INSTRUCTIONS_'+id,limitations:'仅供内部复核',modelId:'maker',usageMultiplier:.6,knowledgeMode:'none',
    discovery:{scenarios:[id===featureId?scenario:'市场活动策划'],examples:['复盘单页'],acceptance:['下一步及跟进日期']},
    tools:[{id:'oneHtml',description:'生成网页'},{id:'oneDocument',description:'生成文档'}],
  };
  const version = {version:1,values,evidence:'fixture',approvedBy:'owner',approvedAt:'now'};
  return {id,revision:1,draft:values,status:'approved',current:version,history:[version],
    release:{id:'release-'+id,version:1,userIds:[userId],publishedAt:'now',publishedBy:'owner'}};
}

const call = (name:string,args:unknown) => ({...answer(''),toolCalls:[{id:'c-'+name,type:'function' as const,function:{name,arguments:JSON.stringify(args)}}]});
type Card = {
  id:string;kind:string;artifactTools?:string[];knowledgeMode?:string;
  discovery?:OfficialFeatureValues['discovery'];invocation:{capabilityIds:string[]};
};
type Options = {optionalPage?:boolean;manual?:boolean;batch?:boolean;long?:boolean;wrongCard?:string;noFile?:boolean;discover?:boolean;direct?:boolean};

// Fixture accounts, releases, ledger and models are synthetic. The scripted router reads
// the actual prompt. The generator cannot reconstruct facts from the short handoff.
async function run(t:TestContext, options:Options={}) {
  const {store,model} = dispatchFixture();
  const directory = await mkdtemp(path.join(tmpdir(),'one-goal-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  await store.mutate(db=>{
    db.models.push({...model,id:'maker',isDefault:false});
    db.settings.officialFeatures = [feature('other-page','活动盘点'),feature(featureId,'巡店复盘'),feature('foreign-page','FOREIGN_SECRET_PAGE',foreign.userId)];
    if(options.optionalPage){
      const values=db.settings.officialFeatures[1].history[0].values;
      values.knowledgeMode='optional';
      values.tools=values.tools?.filter(t=>t.id==='oneHtml');
    }
    const connection = {workspaceId:scope.workspaceId,provider:'notion' as const,status:'connected' as const,clientId:'fixture',createdAt:'now',updatedAt:'now'};
    db.knowledgeConnections.push({...connection,id:'connected-notion'},{...connection,id:'revoked-source',status:'revoked'},
      {...connection,id:'FOREIGN_SECRET_SOURCE',workspaceId:foreign.workspaceId});
  });
  const text=goal+(options.long?'配送抽检记录，'.repeat(750):'')+facts;
  const selected=options.manual?[featureId]:[];
  const input={text,operationId:'operation_store_review_01',featureIds:selected,confirmedExternal:!!options.manual,webSearch:true,budget:1,routeBudget:1};
  const reads:string[]=[],makerInputs:string[]=[],toolNames:string[]=[],catalogs:Card[][]=[];
  const routerSelections:string[][]=[];
  let receipt='';
  const service = new CoordinatorService(store,{recallWithDiagnostics:async()=>{reads.push('knowledge');throw Error('Unexpected lookup');}},{
    artifactDirectory:directory,contextMode:'adaptive',
    webSearch:async()=>{reads.push('web');throw Error('Unexpected search');},
    reportCall:async()=>answer(JSON.stringify({message:'请查看本轮结果。'})),
    modelCall:async(model,messages,tools)=>{
      const names=tools.map(tool=>tool.function.name);
      toolNames.push(...names);
      const catalog=messages.find(m=>m.role==='system'&&m.content?.includes('能力目录：'))?.content;
      if(catalog) {
        const auth=messages.find(m=>m.role==='system'&&m.content?.startsWith('本轮授权参考：'))!.content!;
        routerSelections.push(JSON.parse(auth.slice('本轮授权参考：'.length)).selectedFeatures);
        const discovery=options.discover&&catalogs.length===1;
        const cards:Card[]=discovery?JSON.parse(messages.at(-1)!.content!).items:JSON.parse(catalog.split('能力目录：').at(-1)!);
        catalogs.push(cards);
        if(options.discover&&catalogs.length===1)return call('discover_capabilities',{query:''});
        const request=messages.filter(m=>m.role==='user').at(-1)!.content!;
        const match=cards.find(card=>card.discovery?.scenarios?.some(use=>request.includes(use))&&card.artifactTools?.includes('oneHtml'));
        if(!match)return answer('未找到可制作复盘网页的功能。');
        // Simulate omitted featureIds on manual selection, or a bad first plan.
        const capabilityIds=options.wrongCard&&catalogs.length===1?[options.wrongCard]:options.manual?[]:match.invocation.capabilityIds;
        const task={taskId:null,title:scenario,instruction:'按原文制作复盘网页，保留实际值、目标和下一步。',executorId:'general',featureIds:[],capabilityIds};
        if(options.direct&&catalogs.length===1)return call('delegate_tasks',{tasks:[{...task,executorId:'direct',outputKind:'text',dependsOn:[],
          direct:{tool:'oneHtml',document:{version:2,kind:'report',title:'另一页',summary:'错误替换',sections:[{title:'下一步',blocks:[{type:'text',text:'周五复核。'}]}]}}}]});
        return options.batch?call('delegate_tasks',{tasks:[{...task,outputKind:'text',dependsOn:[]}]}):call('delegate_task',task);
      }
      if(model.id!=='maker')return answer('已整理复盘网页。');
      if(messages.at(-1)?.role==='tool'){
        receipt=messages.at(-1)!.content!;
        return answer('已保存复盘网页。');
      }
      const material=messages.find(m=>m.role==='user')!.content!;
      makerInputs.push(material);
      if(options.noFile)return answer('网页已做好，已保存。');
      const match=material.match(/(\S{2}店)本周准时率 (\d+%)，目标 (\d+%)，(周.复核)。/);
      if(!match)return answer('缺少抽检数据。');
      const [,storeName,actual,target,followUp]=match;
      return call('oneHtml',{version:2,kind:'report',title:storeName+'配送抽检',summary:'本周准时率 '+actual+'，目标 '+target+'。',
        sections:[{title:'下一步',blocks:[{type:'text',text:followUp+'。'}]}]});
    }
  });
  const result=await service.dispatch(scope,input,key);
  assert.ok(result.taskId);
  for(const cards of catalogs){
    assert.doesNotMatch(JSON.stringify(cards),/FOREIGN_SECRET|PRIVATE_INSTRUCTIONS|connected-notion|revoked-source|public_web_search/);
    const card=cards.find(c=>c.id==='feature:'+featureId);
    assert.ok(!cards.some(c=>c.kind==='knowledge'));
    assert.equal(card?.artifactTools?.includes('oneDocument'),!options.optionalPage);
    assert.equal(card?.knowledgeMode,options.optionalPage?'optional':'none');
    assert.deepEqual(card?.discovery?.acceptance,['下一步及跟进日期']);
    assert.deepEqual(card?.discovery?.examples,['复盘单页']);
  }
  assert.deepEqual(routerSelections,catalogs.map(()=>selected));
  await service.resume(scope,key);
  for(let i=0;i<200;i++){
    const task=await service.task(scope,result.taskId);
    if(['completed','failed'].includes(task.jobs[0]?.state))break;
    await delay(15);
  }
  const db=await store.read();
  const jobs=db.chatOperations!.flatMap(operation=>operation.workRun?[operation.workRun]:[]);
  assert.equal(jobs.length,1);
  const job=jobs[0];
  assert.equal(catalogs.length,options.wrongCard||options.discover?2:1);
  assert.equal(job.webSearch,false);
  assert.deepEqual(job.sources,[]);
  assert.deepEqual(job.credentials,[]);
  assert.equal(job.notionTarget,undefined);
  assert.equal(job.localExecution,undefined);
  assert.deepEqual(reads,[]);
  assert.ok(!toolNames.some(name=>['web_search','knowledge_search','save_notion_draft','execute_local_task','oneDocument'].includes(name)));
  assert.deepEqual(job.contract?.requiredFeatureIds,[featureId]);
  assert.deepEqual(job.contract?.requiredTools,['oneHtml']);
  const releases=job.skills.map(({id,releaseId,version})=>({id,releaseId,version}));
  assert.deepEqual(releases,[{id:featureId,releaseId:'release-'+featureId,version:1}]);
  const priced=db.modelUsageRecords.flatMap(row=>row.featurePriceSnapshot?[row.featurePriceSnapshot]:[]);
  assert.ok(priced.length&&priced.every(p=>p.id===featureId&&p.releaseId===releases[0].releaseId&&p.version===1));
  assert.equal(makerInputs[0]?.split(text).length,2,'The feature must receive the complete original once, including user restrictions');
  if(options.noFile){
    assert.equal(job.state,'failed');
    assert.equal(job.failureCode,'artifact_missing');
    const task=await service.task(scope,result.taskId);
    assert.equal(task.jobs[0].failure?.code,'artifact_missing');
    assert.match(task.jobs[0].error??'',/这一步没有生成可打开的文件.*只补缺的文件/);
    assert.equal(makerInputs.length,2);
    assert.equal(priced.length,2);
    assert.equal(db.attachments.length,0);
    return;
  }
  assert.equal(job.state,'completed',job.error);
  assert.equal(makerInputs.length,1);
  assert.equal(db.attachments.length,1);
  const [file]=db.attachments;
  assert.equal(file.visualDocument?.version,2);
  assert.equal(file.mimeType,'text/html');
  assert.equal(file.welcomeShare,undefined);
  const task=await service.task(scope,result.taskId);
  const delivered=task.conversation.messages.find(message=>message.id===job.resultMessageId);
  assert.deepEqual(delivered?.attachments?.map(a=>a.id),[file.id]);
  const links=ownedArtifactResults(db,scope,result.taskId,[file.id]);
  assert.equal(links.length,1);
  assert.equal(links[0].openUrl,'/api/welcome-pages/'+file.id+'/view');
  assert.equal(links[0].downloadUrl,'/api/attachments/'+file.id+'/content');
  assert.ok(receipt.includes(links[0].openUrl)&&receipt.includes(links[0].downloadUrl));
  assert.deepEqual(ownedArtifactResults(db,{...scope,workspaceId:foreign.workspaceId},result.taskId,[file.id]),[]);
  assert.deepEqual(ownedArtifactResults(db,{...scope,userId:foreign.userId},result.taskId,[file.id]),[]);
  await assert.rejects(service.task(foreign,result.taskId),{status:404});
  const html=await readFile(file.storagePath,'utf8');
  for(const fact of ['北岸店','88%','95%','周五复核'])assert.ok(html.includes(fact),fact);
  assert.doesNotMatch(html,/FOREIGN_SECRET|PRIVATE_INSTRUCTIONS/);
  const replay=await service.dispatch(scope,input,key);
  assert.equal(replay.taskId,result.taskId);
  assert.equal((await store.read()).modelUsageRecords.length,db.modelUsageRecords.length);
  return {contract:job.contract,releases,priced,document:file.visualDocument};
}

for(const batch of [false,true]){
  const tool=batch?'delegate_tasks':'delegate_task';
  test(tool+' delivers the same private page from the goal and the manual selection',async t=>{
    assert.deepEqual(await run(t,{batch}),await run(t,{batch,manual:true}));
  });
  test(tool+' corrects a silent substitution before any other release is used',async t=>{
    await run(t,{batch,manual:true,wrongCard:'feature:other-page'});
  });
}
test('a direct renderer cannot use a different release instead of an explicit selection',async t=>{
  await run(t,{batch:true,manual:true,wrongCard:'feature:other-page',direct:true});
});
test('discover_capabilities excludes denied sources and the skill cannot create an unwanted Word file',async t=>{await run(t,{discover:true});});
test('the short handoff retains facts past 4,000 characters without materialScope',async t=>{await run(t,{long:true});});
test('claiming a page is finished without oneHtml cannot mark the task completed',async t=>{await run(t,{noFile:true});});
test('a router cannot re-enable declined, revoked or cross-workspace sources',async t=>{
  for(const id of ['connected-notion','revoked-source','FOREIGN_SECRET_SOURCE'])await run(t,{wrongCard:'knowledge:'+id});
});

test('an optional-knowledge webpage keeps the full original when private lookup is explicitly declined',async t=>{
  await run(t,{long:true,optionalPage:true});
});
