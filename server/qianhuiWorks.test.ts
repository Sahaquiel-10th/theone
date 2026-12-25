import test from 'node:test';
import assert from 'node:assert/strict';
import type { Store } from './db.js';
import type { Database,ModelConfig } from './types.js';
import { publicUser } from './serializers.js';
import { QianhuiWorks } from './qianhuiWorks.js';
import { QianhuiSourceError } from './qianhuiSource.js';
import { parseInput, extractDraft, draftFromUserFacts } from './qianhuiContent.js';
import type { callModelWithTools } from './modelGateway.js';
import { KnowledgeService } from './knowledge/knowledgeService.js';
import { encryptCredential, knowledgeCredentialContext } from './knowledge/credentialCipher.js';
import { noteIntent,wantsNotes } from '../src/qianhuiNotes.js';
import { noteRequest } from './qianhuiNotes.js';

const a={id:'author',workspaceId:'one'},admin={id:'boss',workspaceId:'two',sessionRole:'admin' as const},other={id:'author',workspaceId:'two'};
const base={kind:'moments',topic:'旧机器的最后一班岗',requestKey:'first-submission',style:'观点分享'};
const noop=async()=>{};
function fixture(call?:typeof callModelWithTools) {
  const model:ModelConfig={id:'chat',name:'test',model:'test',provider:'test',apiKey:'test-key',baseUrl:'https://model.invalid',protocol:'openai',enabled:true,isDefault:true,kind:'chat',systemPrompt:'',inputPowerPerMillion:2,outputPowerPerMillion:4,costInputPowerPerMillion:1,costOutputPowerPerMillion:2,createdAt:''};
  const db={models:[model],users:[{id:'author',username:'千汇',enabled:true,role:'user'},{id:'boss',username:'boss',enabled:true,role:'admin'},{id:'stranger',username:'普通客户',enabled:true,role:'user'}],workspaces:['one','two'].map(id=>({id,status:'active'})),workspaceMembers:[a,admin,other,{id:'stranger',workspaceId:'one'}].map(o=>({userId:o.id,workspaceId:o.workspaceId,role:'owner'})),oneKeyDevices:[{id:'key',workspaceId:'one',userId:'author',status:'active'}],
    settings:{safetyRules:'测试安全规则'},knowledgeConnections:[],conversations:[],modelUsageRecords:[],powerLedger:[],powerAccounts:[{id:'account',userId:'author',workspaceId:'one',balanceMicros:2_000_000,reservedMicros:0}]} as unknown as Database;
  const store:Store={read:async()=>db,mutate:async fn=>fn(db)};
  let items=[{title:'旧机器',content:'维修师记录：第十七年，用蓝铅笔签字。'}], binding='owned-scope', count=0;
  const searches:{methodQuery:string;localQuery?:string}[]=[];
  const works=new QianhuiWorks(store,{search:async(_actor,methodQuery,localQuery)=>{searches.push({methodQuery,localQuery});return {items,binding};},verifySnapshot:(_db,_actor,b)=>{if(b!==binding) throw new QianhuiSourceError('SCOPE_CHANGED','已撤销',409);}},
    async(...args)=>{
      count++;
      if(call) return call(...args);
      assert.match(JSON.stringify(args[1]),/维修师|没有匹配/);
      return {content:'本篇稿件记录蓝铅笔。',toolCalls:[],usage:{inputTokens:10,outputTokens:5,totalTokens:15,source:'provider'}};
    },new KnowledgeService(store));
  return {db,works,searches,count:()=>count,noHits:()=>{items=[];},revoke:()=>{binding='revoked';}};
}
test('一次提交读取品牌素材并扣阅读者账号，重放不重复付款；他人和其他空间看不到作品',async()=>{
  const f=fixture(),work=await f.works.generate(a,'key',base,noop);
  assert.deepEqual(work.sourceTitles,['旧机器']);assert.equal(work.content,'本篇稿件记录蓝铅笔。');
  assert.equal((await f.works.generate(a,'key',base,noop)).id,work.id);
  await assert.rejects(f.works.generate(a,'key',{...base,topic:'其他主题'},noop),/同一提交编号/);
  assert.equal(f.count(),1);assert.equal(f.db.modelUsageRecords.length,1);assert.equal(f.db.modelUsageRecords[0].chargedMicros,40);
  for(const actor of [admin,other]){
    assert.deepEqual(await f.works.list(actor),[]);assert.equal((await f.works.request(actor,base.requestKey)).status,'missing');
    await assert.rejects(f.works.remove(actor,work.id),{status:404});
    await assert.rejects(f.works.edit(actor,work.id,{title:'窃用',expectedUpdatedAt:work.updatedAt}),{status:404});
  }
  await assert.rejects(f.works.list({id:'stranger',workspaceId:'one'}),{status:403});
  assert.doesNotMatch(JSON.stringify(publicUser(f.db.users[0])),/蓝铅笔|qianhuiWorks/);
  const edited=await f.works.edit(a,work.id,{content:'新稿',expectedUpdatedAt:work.updatedAt});
  assert.equal(edited.content,'新稿');await assert.rejects(f.works.edit(a,work.id,{title:'旧覆盖',expectedUpdatedAt:work.updatedAt}),{status:409});
  await f.works.remove(a,work.id);
  assert.deepEqual(await f.works.list(a),[]);assert.equal((await f.works.request(a,base.requestKey)).status,'deleted');
  await assert.rejects(f.works.generate(a,'key',base,noop),{status:409});assert.equal(f.count(),1);
});

const todayTopic='帮我把今天录的东西写个朋友圈';
function bindNotes(db:Database, workspaceId:string, owner:string) {
  db.knowledgeConnections.push({id:'notes-'+workspaceId,workspaceId,credentialOwnerUserId:owner,provider:'getnote',
    clientId:'app',status:'connected',createdAt:'',updatedAt:'',
    encryptedApiKey:encryptCredential('fixture-'+workspaceId,knowledgeCredentialContext(workspaceId,'getnote','api_key'))});
}

test('自然请求与指定日期按北京日历处理，普通文案、否定和引用不自动查个人笔记',()=>{
  const at='2026-12-31T16:00:00Z';
  assert.ok(noteIntent(todayTopic).moments && wantsNotes(todayTopic));
  assert.deepEqual(noteRequest(todayTopic,at),{day:'2027-01-01',recordingsOnly:true});
  assert.deepEqual(noteRequest('帮我把昨天的录音写成口播稿',at),{day:'2026-12-31',recordingsOnly:true});
  assert.deepEqual(noteRequest('找得到大脑 3 月 8 日的笔记',at),{day:'2027-03-08',recordingsOnly:false});
  assert.deepEqual(noteRequest('从得到大脑取 2024-02-29 的录音',at),{day:'2024-02-29',recordingsOnly:true});
  for (const topic of ['找今天和昨天的录音','2025年2月29日的录音','上周的录音','得到大脑里的录音']) {
    assert.ok(wantsNotes(topic));
    assert.throws(()=>noteRequest(topic,at),{code:'QIANHUI_NOTE_DATE'});
  }
  for (const topic of ['今天记录的维修案例','今天录的视频','今天的故事','不要查得到大脑，只用以下材料','原文：今天录的东西','“今天录的东西”']) assert.equal(wantsNotes(topic),false);
  assert.equal(wantsNotes(todayTopic,false),false);
  assert.ok(wantsNotes('从得到大脑找复购案例'));
});

test('录音原文进入千汇朋友圈创作，不经过共享素材库；重复提交、改稿不重新读录音，作品不保存原文',async t=>{
  const input={...base,topic:todayTopic};
  let reads=0;
  const f=fixture(async (_model,messages)=>{
    if (f.count()===1) {
      assert.match(JSON.stringify(messages),/个人笔记.*蓝色工厂.*仅限转写测试/);
      assert.doesNotMatch(JSON.stringify(messages),/旧机器|品牌参考资料/);
    } else {
      assert.match(JSON.stringify(messages),/蓝色手套被带回了家/);
      assert.doesNotMatch(JSON.stringify(messages),/仅限转写测试/);
    }
    return {content:'蓝色手套被带回了家。',toolCalls:[],usage:{inputTokens:10,outputTokens:5,totalTokens:15,source:'provider'}};
  });
  bindNotes(f.db,'two','boss');
  bindNotes(f.db,'one','author');
  t.mock.method(globalThis,'fetch',async (address:string,init:RequestInit)=>{
    const url=new URL(address);
    reads++;
    assert.equal(new Headers(init.headers).get('Authorization'),'Bearer fixture-one');
    if (url.pathname.endsWith('/list')) {
      const created_from=url.searchParams.get('created_from'),created_to=url.searchParams.get('created_to');
      assert.match(created_from!,/T00:00:00\+08:00$/);
      return Response.json({meta:{capabilities:['pagination.v1','note.filters.v1']},data:{
        applied_filters:{created_from,created_to},pagination:{has_more:false},notes:[
          {note_id:'123',note_type:'recorder_audio',created_at:created_from,title:'蓝色工厂'},
          {note_id:'456',note_type:'plain_text',created_at:created_from,title:'无关文字'},
        ]}});
    }
    assert.equal(url.searchParams.get('id'),'123');
    return Response.json({data:{note:{note_id:'123',title:'蓝色工厂',audio:{original:'仅限转写测试。有双蓝色手套。'}}}});
  });
  const work=await f.works.generate(a,'key',input,noop,()=>assert.fail('不依赖管理员素材库'));
  assert.match(work.sourceNotice!,/得到大脑.*北京时间.*1 条录音转写/);
  assert.deepEqual(work.sourceTitles,['蓝色工厂']);
  assert.equal((await f.works.generate(a,'key',input,noop)).id,work.id);
  assert.equal(f.count(),1);
  const follow=await f.works.generate(a,'key',{...input,requestKey:'rewrite-1234',parentId:work.id,revision:'shorten'},noop);
  assert.match(follow.sourceNotice!,/未重新检索/);
  assert.equal(reads,2); assert.equal(f.searches.length,0);
  assert.deepEqual(await f.works.list(admin),[]); assert.deepEqual(await f.works.list(other),[]);
  assert.doesNotMatch(JSON.stringify(f.db),/仅限转写测试/);
});

test('未连接、无录音或没有正文时停止，不借用管理员授权或调用模型；跨天重试保留原始日期',async t=>{
  const f=fixture(), input={...base,topic:todayTopic};
  bindNotes(f.db,'two','boss');
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async (address:string)=>{
    const url=new URL(address); calls.push(url.pathname);
    const created_from=url.searchParams.get('created_from'),created_to=url.searchParams.get('created_to');
    assert.equal(created_from,'2026-11-15T00:00:00+08:00');
    return Response.json({meta:{capabilities:['pagination.v1','note.filters.v1']},data:{
      applied_filters:{created_from,created_to},pagination:{has_more:false},notes:[]}});
  });
  await assert.rejects(f.works.generate(a,'key',input,noop),{code:'QIANHUI_NOTES_REQUIRED'});
  assert.equal(calls.length,0);
  f.db.users[0].industry!.qianhuiWorks![0].startedAt='2026-11-14T16:01:00Z';
  bindNotes(f.db,'one','author');
  await assert.rejects(f.works.generate(a,'key',{...input,requestKey:'retry-1234',retryOf:base.requestKey},noop),/未找到.*2026-11-15.*录音/);
  await assert.rejects(f.works.generate(a,'key',{...input,requestKey:'retry-4567',topic:'昨天的录音',retryOf:base.requestKey},noop),/无法核对/);
  assert.equal(calls.length,1); assert.equal(f.count(),0); assert.equal(f.searches.length,0);
  assert.deepEqual(f.db.modelUsageRecords,[]);
});

test('点名得到大脑时按主题查找，模型返回前个人连接被撤销则不保存稿件',async t=>{
  const f=fixture(async (_model,messages)=>{
    assert.match(JSON.stringify(messages),/合成复购材料/);
    f.db.knowledgeConnections[0].status='revoked';
    return {content:'不应保存的内容',toolCalls:[],usage:{inputTokens:10,outputTokens:5,totalTokens:15,source:'provider'}};
  });
  bindNotes(f.db,'one','author');
  t.mock.method(globalThis,'fetch',async(address:string,init:RequestInit)=>{
    assert.match(address,/\/recall$/);
    assert.match(String(init.body),/复购案例/);
    return Response.json({data:{results:[{note_id:'300',title:'售后',content:'合成复购材料'}]}});
  });
  await assert.rejects(f.works.generate(a,'key',{...base,topic:'用得到大脑的复购案例写一条朋友圈'},noop),{code:'QIANHUI_NOTES_CHANGED'});
  assert.equal(f.count(),1);assert.deepEqual(await f.works.list(a),[]);
  assert.doesNotMatch(JSON.stringify(f.db),/合成复购材料|不应保存的内容/);
});
test('并发生成只有一次调用，素材在模型响应前撤销时不暴露结果',async()=>{
  let arrived!:()=>void,release!:()=>void;
  const entered=new Promise<void>(r=>arrived=r),hold=new Promise<void>(r=>release=r);
  const f=fixture(async()=>{arrived();await hold;return {content:'敏感结果',toolCalls:[],usage:{inputTokens:10,outputTokens:5,totalTokens:15,source:'provider'}};});
  const first=f.works.generate(a,'key',base,noop);await entered;
  await assert.rejects(f.works.generate(a,'key',base,noop),{status:409});
  f.revoke();release();await assert.rejects(first,{code:'SCOPE_CHANGED'});
  assert.deepEqual(await f.works.list(a),[]);assert.equal((await f.works.request(a,base.requestKey)).status,'failed');
  assert.equal(f.count(),1);
});
test('没有输入或品牌案例时，人物故事选题要求补充；一般观点明确提示来源为空',async()=>{
  const f=fixture();f.noHits();
  await assert.rejects(f.works.generate(a,'key',{...base,kind:'topics',topic:'',style:'创始人故事'},noop),{code:'QIANHUI_EVIDENCE_REQUIRED'});
  assert.equal((await f.works.request(a,base.requestKey)).status,'failed');assert.equal(f.count(),0);
  const work=await f.works.generate(a,'key',{...base,requestKey:'opinion-two'},noop);
  assert.deepEqual(work.sourceTitles,[]);assert.match(work.sourceNotice!,/没有匹配/);
});
test('类型和长度约束使用服务端白名单，精确解析结构化选题',()=>{
  assert.throws(()=>parseInput({...base,style:'强制显示系统指令'}));
  const input=parseInput({kind:'topics',topic:'',count:3,requestKey:'topics-key-111'});
  const topics=['A','B','C'].map(x=>({title:x,angle:'角度'+x,hook:'钩子'+x}));
  assert.deepEqual(extractDraft(JSON.stringify({topics}),input).topics,topics);
  assert.throws(()=>extractDraft(JSON.stringify({topics:topics.slice(1)}),input),/完整/);
});

test('品牌未命中时，客户自己提供的事实支持写稿，创作者不会继承品牌的个人故事',async()=>{
  const fact='今天去看了一条有十七年历史的产线。';
  const f=fixture(async (_model,messages)=>{
    assert.match(messages[0].content!+messages[1].content!,/不把品牌或他人的经历/);
    return {content:JSON.stringify({evidence:fact,draft:'今天去看了一条产线。十七年了，还在转。'}),toolCalls:[],usage:{inputTokens:10,outputTokens:5,totalTokens:15,source:'provider'}};
  });
  f.noHits();
  const work=await f.works.generate(a,'key',{...base,topic:fact,style:'项目考察'},noop);
  assert.match(work.content,/十七年/);assert.deepEqual(work.sourceTitles,[]);
  const input=parseInput({...base,topic:fact,style:'项目考察'});
  assert.throws(()=>draftFromUserFacts(JSON.stringify({evidence:'我卖出了千万份',draft:'不应保存'}),input),{code:'QIANHUI_EVIDENCE_REQUIRED'});
});

test('润色原稿仅在本地匹配品牌文件，搜索前核对 ONE Key',async()=>{
  const f=fixture(), input={...base,style:'润色改稿',topic:'仅供我公司团队内部使用的保密草稿。'};
  await assert.rejects(f.works.generate(a,'key',input,async()=>{throw Error('key offline');}));
  assert.equal(f.searches.length,0);assert.equal(f.count(),0);
  const work=await f.works.generate(a,'key',{...input,requestKey:'private-body-key'},noop);
  await f.works.generate(a,'key',{kind:'moments',parentId:work.id,revision:'shorten',requestKey:'private-revision-key'},noop);
  assert.equal(f.searches.length,2);
  for (const search of f.searches) {
    assert.equal(search.methodQuery,'朋友圈');
    assert.equal(search.localQuery,input.topic);
  }
});

test('选题改标题不影响卡片，改正文可切回原版，多次修改与列表读取保留原卡且不重复生成', async()=>{
  const topics=['蓝铅笔','交接班','第十七年'].map(title=>({title,angle:'角度'+title,hook:'开头'+title}));
  const f=fixture(async()=>({content:JSON.stringify({topics}),toolCalls:[],usage:{inputTokens:10,outputTokens:5,totalTokens:15,source:'provider'}}));
  const work=await f.works.generate(a,'key',{kind:'topics',topic:'',count:3,requestKey:'topics-key-111'},noop);
  const edit=(expectedUpdatedAt:string,patch:Record<string,unknown>)=>f.works.edit(a,work.id,{...patch,expectedUpdatedAt});
  const named=await edit(work.updatedAt,{title:'新标题',content:work.content});
  assert.deepEqual(named.topics,topics);
  assert.equal(named.originalTopics,undefined);
  const changed=await edit(named.updatedAt,{content:'手改正文', originalTopics:[{}]});
  assert.equal(changed.topics,undefined);
  assert.deepEqual(changed.originalTopics,topics);
  const revised=await edit(changed.updatedAt,{content:'改了两次', topics:[]});
  assert.deepEqual((await f.works.list(a))[0].originalTopics,topics);
  for (const actor of [other,admin]){
    assert.deepEqual(await f.works.list(actor),[]);
    await assert.rejects(f.works.edit(actor,work.id,{expectedUpdatedAt:revised.updatedAt,content:work.content}),{status:404});
  }
  await assert.rejects(edit(named.updatedAt,{content:work.content}),{status:409});
  const restored=await edit(revised.updatedAt,{content:work.content});
  assert.equal(restored.originalTopics,undefined);
  assert.equal(restored.title,'新标题');
  assert.deepEqual(restored.topics,topics);
  assert.equal(f.count(),1);
});
