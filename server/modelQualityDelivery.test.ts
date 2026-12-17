import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {dispatchFixture, evalScope as scope, evalAnswer as answer} from '../scripts/eval/dispatchFixture.js';
import {CoordinatorService} from './coordinatorService.js';
import {qualityStatus, saveQuality} from './modelQuality.js';
import type {OfficialFeatureValues} from './officialFeatures.js';

const call = (name:string,args:unknown) => ({...answer(''),toolCalls:[{id:'c-'+name,type:'function' as const,function:{name,arguments:JSON.stringify(args)}}]});
const key = async () => {};

// The same synthetic gateway responds in both runs. Verify the selected model at
// execution, in the scoped usage records, and on the task that owns the real file.
test('the guide preference changes the actual HTML producer without rerouting chat or adding model calls',async t=>{
  const {store,model}=dispatchFixture();
  const directory=await mkdtemp(path.join(tmpdir(),'one-guide-quality-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const baseline=model.id,alternate='guide-model';
  await store.mutate(db=>{
    db.models[0].model='gpt-6.2-astra';
    db.models.push({...model,id:alternate,model:'gpt-6.3-astra',isDefault:false});
    const values:OfficialFeatureValues={
      name:'办事指南',author:'ONE',description:'用网页整理不同情况的办事流程',integration:'question_answer',knowledgeMode:'none',
      modelId:baseline,allowGuideModelChoice:true,
      instructions:'按原材料区分情况并交付指南。',limitations:'不外发',tools:[{id:'oneHtml',description:'制作私有网页'}],
    };
    const version={version:1,values,evidence:'fixture',approvedBy:'owner',approvedAt:'now'};
    db.settings.officialFeatures=[{id:'guide',revision:1,status:'approved',draft:values,current:version,history:[version],
      release:{id:'guide-1',version:1,userIds:[scope.userId],publishedAt:'now',publishedBy:'owner'}}];
  });
  const routerCalls:string[]=[],guideCalls:string[]=[];
  const service=new CoordinatorService(store,{recallWithDiagnostics:async()=>assert.fail('unexpected retrieval')},{
    artifactDirectory:directory,contextMode:'adaptive',
    reportCall:async()=>answer(JSON.stringify({message:'已整理签到指南。'})),
    modelCall:async(current,messages,tools)=>{
      if(tools.some(tool=>tool.function.name==='delegate_task')){
        routerCalls.push(current.id);
        const catalog=messages.find(m=>m.role==='system'&&m.content?.includes('能力目录：'))!.content!;
        const cards=JSON.parse(catalog.split('能力目录：').at(-1)!) as {id:string;artifactTools?:string[]}[];
        const card=cards.find(c=>c.artifactTools?.includes('oneHtml'));
        if(!card)return answer('未找到已开放的网页功能。');
        return call('delegate_task',{taskId:null,title:'签到指南',instruction:'按本轮材料编排签到流程。',executorId:'general',featureIds:[],capabilityIds:[card.id]});
      }
      if(!tools.some(tool=>tool.function.name==='oneHtml'))return answer('未制作网页。');
      guideCalls.push(current.id);
      if(messages.at(-1)?.role==='tool')return answer('指南已保存。');
      return call('oneHtml',{version:2,kind:'guide',title:'青禾读书会签到指南',summary:'到场后先确认是否已报名。',
        sections:[{title:'签到',blocks:[{type:'list',items:['已报名直接入场','未报名先登记']}]}]});
    }
  });
  for(const mode of ['off','on','paused']){
    const enabled=mode==='on';
    if(mode==='paused')await store.mutate(db=>{db.models[1].enabled=false;});
    if(enabled)await store.mutate(db=>saveQuality(db,scope,{enabled:true,revision:qualityStatus(db,scope).revision}));
    assert.equal(qualityStatus(await store.read(),scope).active,enabled);
    const result=await service.dispatch(scope,{text:'做一个 HTML 操作指南。青禾读书会签到，已报名直接入场，未报名先登记。',operationId:'guide_quality_'+mode,budget:1,routeBudget:1},key);
    assert.ok(result.taskId,'The opted-in page skill must be discoverable from the goal');
    await service.resume(scope,key);
    for(let i=0;i<200;i++){
      const task=await service.task(scope,result.taskId);
      if(['completed','failed'].includes(task.jobs[0]?.state))break;
      await delay(15);
    }
    const db=await store.read();
    const job=db.chatOperations!.find(o=>o.conversationId===result.taskId&&o.workRun)!.workRun!;
    assert.equal(result.message?.content.includes('自动选模型已暂停'),mode==='paused');
    const expected=enabled?alternate:baseline;
    assert.equal(job.state,'completed',job.error);
    assert.equal(job.modelId,baseline);
    assert.equal(job.skills[0].values.modelId,baseline);
    assert.equal(job.guideModelChoice?.modelId,enabled?alternate:undefined);
    assert.deepEqual(job.contract?.requiredTools,['oneHtml']);
    assert.deepEqual(routerCalls.splice(0),[baseline]);
    assert.deepEqual(guideCalls.splice(0),[expected,expected]);
    const usage=db.modelUsageRecords.filter(row=>row.conversationId===result.taskId&&row.featurePriceSnapshot?.releaseId==='guide-1');
    assert.deepEqual(usage.map(row=>row.modelId),[expected,expected]);
    const files=db.attachments.filter(file=>file.conversationId===result.taskId);
    assert.equal(files.length,1);
    assert.equal(files[0].status,'ready');
    assert.equal(files[0].mimeType,'text/html');
    assert.match(await readFile(files[0].storagePath,'utf8'),/未报名先登记/);
  }
});
