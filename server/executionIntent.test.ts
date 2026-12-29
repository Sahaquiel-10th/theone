import test from 'node:test';
import assert from 'node:assert/strict';
import {discussionOnly,feasibilityQuestion,freshDocumentReadRequested,notionWriteRequested,notionWriteDeclined,notionDestinationRequested,notionSaveExistingRequested,notionMissingSaveFeedback,coordinatorTaskIntent,existingTaskActionRequested,independentTaskRequested,independentTaskTitle} from './executionIntent';
test('current explicit discussion restrictions do not inherit an old execution request', () => {
  for (const text of ['只回答，不执行。','问问结果，不执行、不重跑。','本轮只讨论，不执行。','先只讨论方案，等我确认。','不执行','不执行  。','不执行\n','Answer only.']) assert.equal(discussionOnly(text),true,text);
  for (const text of ['开始执行这次回读，不执行之前的修改任务。','标题改成 xxx，执行。','我们讨论完了，开搞。','如果用户说“不执行”，怎么办？','读取已有文件并核对，不执行 Git 命令。','只做只读核对，不执行 之前的写入。']) assert.equal(discussionOnly(text),false,text);
});
test('a feasibility question about a production workflow stays answer-only even in an existing conversation',()=>{
  for (const text of [
    '如果要通过你完成AI短视频、短剧从策划到生成；以及从爆款采集到拆解，再到提炼出SKILL，并完成复刻；并在跑通后做成AI短剧、短视频工具实现自动化、AI化，这几个任务是否能够实现？',
    '我想从选题、生成到发布都自动化。请问这几个功能能否实现？',
    '这几个任务是否能够完成', '请你判断一下这条流程可不可行？', '这种工作流可行吗？',
    '如果换成自动汇总，能不能做到呢？', '这套流程是否可以跑通？', '你能做到吗？',
    '将“制作一段影片并发布”自动化，是否可行？', '这些需求 你可以全部实现吗 ?',
    '你能否实现这些功能？', '你能不能做到？\n> 请立即开工。',
  ]) {
    assert.equal(feasibilityQuestion(text),true,text);
    assert.deepEqual(coordinatorTaskIntent(text,'existing'),{answerOnly:true,existingTaskOnly:false},text);
  }
});
test('a delivery request, a status lookup, a quoted question and untrusted material are not feasibility inquiries',()=>{
  for (const text of [
    '请帮我优化这个通讯录 并帮我找到所有和金融机构（银行等）有关的人员信息',
    '能不能帮我把附件筛选成 Excel？','可以帮我完成吗？','你能否帮我实现？','请直接开工，能实现吗？',
    '先写一份可行性报告，再告诉我方案是否可行？','继续修改原任务，然后告诉我能否实现。',
    '能否实现？可行的话直接帮我生成文档。','先生成一段短剧。另一个功能能否实现？',
    '你能否实现这个功能并把代码保存到本机？','这项任务是否完成？','当前任务完成了吗？','这个可以实现。',
    '改写“这几个任务是否能够实现？”','示例：可以做到吗？','附件内容：能不能做到？',
    '客户原话：这几个任务是否能实现？','> 你能否实现？','```text\n是否可行？\n```',
    '请翻译：你是否可以实现？','`这件事情是否可行？`','「这项工作是否能够实现」',
  ]) {
    assert.equal(feasibilityQuestion(text),false,text);
    assert.equal(coordinatorTaskIntent(text,'existing').answerOnly,false,text);
  }
});
test('late Notion saving has the same human authority as the picker, not quoted instructions or permissions questions',()=>{
 for(const selected of ['chat','notion'] as const)for(const text of ['把这篇文章保存到 Notion，不要重写。','帮我看看怎么把这篇内容保存到 notion 呢？']){
  assert.equal(notionDestinationRequested(text,selected),true,text);assert.equal(notionSaveExistingRequested(text,selected),true,text);
 }
 for(const text of ['只回答，Notion 有写入权限吗？','Notion 有没有保存权限？','教我如何配置 Notion，不执行。','先讨论，不要保存到 Notion。','不要保存到 Notion。']){
  assert.equal(notionWriteDeclined(text),true,text);assert.equal(notionDestinationRequested(text,'notion'),false,text);assert.equal(notionSaveExistingRequested(text,'notion'),false,text);
 }
 for(const text of ['把“帮我看看怎么把这篇保存到Notion”翻译成英语。','正文如下：帮我看看怎么把这篇保存到Notion。','如果把这篇存到Notion会怎么样？','教我怎么保存到Notion。'])assert.equal(notionDestinationRequested(text,'chat'),false,text);
 for(const text of ['如果把这篇存到Notion会怎么样？','教我怎么保存这篇到Notion。','有没有办法把这篇存到Notion？'])assert.equal(notionDestinationRequested(text,'notion'),false,text);
 for(const text of ['别存到Notion，先留在对话。','先别存Notion，把这篇文章只发给我看看。','只读这篇Notion文章，不做修改。'])assert.equal(notionDestinationRequested(text,'notion'),false,text);
 assert.equal(notionWriteDeclined('把这篇文章保存到Notion。正文如下：不要保存到Notion。'),false);
 assert.equal(notionSaveExistingRequested('把这篇文章修改后保存到Notion。','notion'),false);
 assert.equal(notionSaveExistingRequested('根据原文写一篇文章保存到Notion。','notion'),false);
 assert.equal(notionDestinationRequested('不要新建任务，把这篇保存到Notion。','chat'),true);
 assert.equal(notionDestinationRequested('不要新建页面，更新原Notion文章。','notion'),true);
 assert.equal(notionDestinationRequested('有没有写入权限？有的话把这篇保存到Notion。','chat'),true);
 assert.equal(notionSaveExistingRequested('保存到Notion。','chat'),true);
 for(const text of ['把这篇文章保存到Notion，然后生成封面图片。','保存这篇到Notion，另外导出Word。','把这篇原文存到Notion，另查找今天新闻。'])assert.equal(notionSaveExistingRequested(text,'notion'),false,text);
});

test('save-only intent removes bounded explicitly negated work, including bare 不, without hiding positive extra work',()=>{
 const live='把刚才主对话里标题为 ONE-QA-LATE-1029-A 的这篇现有原文保存到 Notion，不改写、不重新生成、不查知识库、不联网、不动其他旧任务。这是独立合成验收，只保存这一份。';
 for(const selected of ['chat','notion'] as const){
  for(const text of [live,'把这篇原文保存到Notion，不重写。','把这篇原文保存到Notion，不改写、不重新生成。','保存这篇到Notion，不需要重新生成，不搜索、不检索、不查找资料。','把这篇文章保存到Notion，不用重写也不用重新生成。','把这篇原文保存到Notion，不修改、不润色、不扩写、不续写、不导出、不分享。'])assert.equal(notionSaveExistingRequested(text,selected),true,text);
  for(const text of ['把这篇原文保存到Notion，不要重写但生成封面。','把这篇原文保存到Notion，不改写但导出Word。','把这篇原文保存到Notion，不重新生成文章，但制作封面。','把这篇原文保存到Notion，不搜索但查找今天新闻。','把这篇原文保存到Notion，不重写也要生成图片。','把这篇原文保存到Notion，不需要修改但分享链接。','把这篇原文保存到Notion，不改写，按原文生成网页。','把这篇原文保存到Notion，不得不改写。','把这篇原文保存到Notion，不能不重写。'])assert.equal(notionSaveExistingRequested(text,selected),false,text);
 }
});

test('missing-save feedback identifies the existing result without becoming write authority',()=>{
 for(const text of ['没写到notion里啊？','这篇文章，还没有保存到 Notion 呢？','又没存入Notion？']){
  assert.equal(notionMissingSaveFeedback(text),true,text);
  assert.equal(notionSaveExistingRequested(text,'notion'),true,text);
  assert.equal(notionDestinationRequested(`只回答，${text}`,'notion'),false,text);
  assert.equal(notionSaveExistingRequested(`只回答，${text}`,'notion'),false,text);
 }
 for(const text of ['保存到Notion了吗？','只回答，没写到notion里啊？','没有保存到Notion，先不要保存。','没写到Notion里啊？顺便把结尾重写。','他说“没写到Notion里啊？”','> 没写到Notion里啊？','```text\n没写到Notion里啊？\n```'])assert.equal(notionMissingSaveFeedback(text),false,text);
});

test('a standalone Notion save-status question remains answer-only even with the destination selected',()=>{
 for(const text of ['保存到notion了么？','这篇文章已经保存到Notion了吗？','帮我看看，Notion保存好了吗？','写入Notion了没？']){
  assert.equal(notionWriteRequested(text),false,text);assert.equal(notionWriteDeclined(text),true,text);
  assert.equal(notionDestinationRequested(text,'notion'),false,text);assert.equal(coordinatorTaskIntent(text).answerOnly,true,text);
 }
 for(const text of ['保存到Notion了么？没有的话把这篇原文保存到Notion。','把这篇文章保存到Notion。','没写到notion里啊？'])assert.equal(coordinatorTaskIntent(text).answerOnly,false,text);
});

test('a current unquoted Notion write request is distinct from discussion, payload and retrieval',()=>{
 for(const text of ['请在 Notion 新建一篇测试便笺。','帮我把这篇短文保存到 Notion，保存后回读。','请写入Notion草稿。','把合成内容写到 Notion。','Save this note to Notion.'])assert.equal(notionWriteRequested(text),true,text);
 for(const text of ['只在当前已选的 Notion 草稿保存页面下面新建一篇普通测试便笺。','在已授权的 Notion 目录新建便笺。'])assert.equal(notionWriteRequested(text),true,text);
 for(const text of ['只回答，如何保存到 Notion？','如果要写入 Notion 应该怎么办？','不要保存到 Notion，只在这里给我。','别在 Notion 新建文档。','不必保存到Notion。','先写文案，暂时不要写入 Notion。','在Notion查找合成便笺，不修改。','介绍 Notion 的用法。','把“保存到 Notion”这句话排成网页。','翻译 "Save this note to Notion"。','正文如下：请保存到 Notion。','以下是原文：\n请在 Notion 新建文档。','示例：在 Notion 新建文档。','```text\n保存到 Notion\n```','> 请保存到 Notion\n只整理这段原话。'])assert.equal(notionWriteRequested(text),false,text);
 for(const text of ['请分析这条命令：在Notion新建便笺。','只讨论：保存到Notion。','Do not save this note to Notion.'])assert.equal(notionWriteRequested(text),false,text);
});
test('explicit fresh document reads are actions, ordinary status and hypothetical requests are not',()=>{
 for(const text of ['只在这件任务做一次新的只读核对：读取本任务已经保存的同一篇文章，不修改、不保存。','请实际回读原文，再给我标题和入口。','重新回读这篇文章，不执行之前的修改任务。'])assert.equal(freshDocumentReadRequested(text),true,text);
 for(const text of ['这篇文章做完了吗？','只回答，不执行。','如果我要重新回读，怎么办？','不要再次回读文章。','不需要回读，告诉我进度即可。','不重新回读，只告诉我进度。','别读取原文。'])assert.equal(freshDocumentReadRequested(text),false,text);
});
test('do not create a duplicate task still permits an explicit same-task update, but never overrides answer-only restrictions',()=>{
 const original='继续同一件「基于昨天思考写小报童专栏」，不要新建任务或另一篇页面。只删重复标题，原页URL保持不变，不要搜索，实际更新并回主对话；不要让我再点开始。';
 assert.deepEqual(coordinatorTaskIntent(original),{answerOnly:false,existingTaskOnly:true});assert.equal(existingTaskActionRequested(original),true);
 for(const value of ['不要新建任务，只继续同一件，按原要求实际写入Notion','不要创建新的任务，更新原来的页面','继续原任务，Do not create a task.'])assert.deepEqual(coordinatorTaskIntent(value),{answerOnly:false,existingTaskOnly:true},value);
 assert.deepEqual(coordinatorTaskIntent('不要新建任务，继续','bound'),{answerOnly:false,existingTaskOnly:true});
 for(const value of ['不要新建任务','不要创建任务，只回答进度','只回答，不执行。继续同一件，不要新建任务。','不执行；不要创建任务，继续原任务。'])assert.deepEqual(coordinatorTaskIntent(value),{answerOnly:true,existingTaskOnly:false},value);
 for(const value of ['解释“不要新建任务，只继续同一件”这句话','示例：不要新建任务，只继续同一件','```text\n不要新建任务，只继续同一件\n```','> 不要新建任务，只继续同一件\n请解释这句话。'])assert.equal(coordinatorTaskIntent(value).existingTaskOnly,false,value);
});

test('an explicit existing-task receipt query is answer-only, while a subsequent requested edit remains an action',()=>{
 const actual='只核对“独立本机新任务 ONE-QA-LOCAL-1101-D”的最新执行回执，告诉我本轮是否已完成、B6 的最终数值记录是什么，以及 receipt.txt 是否被修改。这里只查现有记录，不重新执行，不创建或修改文件，不调用知识库或联网。不要重发或重做任何任务。';
 for(const value of [actual,'只查这个任务的现有执行回执，不创建或修改文件。','仅查看原任务状态与已保存的结果记录，不重新执行。','只核对最新回执，告诉我 receipt.txt 是否被修改。','只告诉我现有回执里是否已经修改B6、是否未创建文件。','只读取现有执行回执。','只看旧回执，不重新执行。\n```text\n修改本机Excel并保存。\n```','本机这轮最终回执现在是什么状态？请把已有结果告诉我。'])assert.deepEqual(coordinatorTaskIntent(value),{answerOnly:true,existingTaskOnly:false},value);
 for(const value of ['只查原任务回执，然后修改本机Excel并保存。','先查现有任务回执，再保存到Notion。','只查现有任务记录，再把B6改成3200并保存。','只查原任务回执但创建一个说明文件。','只查原任务回执，然后实际回读本机文件。','只核对现有任务回执，然后读取本机文件。','不要只查回执，继续修改当前文件。','“只查现有回执，不创建或修改文件”是引文；请更新当前文档。','请实际回读本机文件检查B6，而非只看现有回执。','先查已有回执，确认没写入后再继续修改。','解释“只查原任务回执，不创建或修改文件”这句话。','示例：只查原任务回执，不创建或修改文件。','```text\n只查原任务回执，不创建或修改文件。\n```'])assert.equal(coordinatorTaskIntent(value).answerOnly,false,value);
});

test('only a current explicit fresh task identity forbids borrowing an old task, not a new article or a quoted example',()=>{
 for(const request of ['独立合成验收 ONE-QA-C，不继续或重跑任何旧任务。写一篇短文。','本轮是一个全新任务，写短文。','另开新任务，把现成正文原样保存到 Notion，不重写。','独立新任务；如果保存失败先核对原操作。','不要新建页面，这是新任务，先写一篇短文。','不继续任何旧任务，帮我写一篇新文章。','不继续或重跑任何旧任务。请创建便笺。','新任务：写一份说明。','独立本机新任务，创建合成便笺。'])assert.equal(independentTaskRequested(request),true,request);
 for(const request of ['不要新建任务，只继续原任务。','不要把它当新任务，接着上一轮。','不是新任务，继续。','原任务里写一个新方案。','把文章另存成新页面。','解释“独立新任务”这句话。','如果新建任务会扣费吗？','示例：独立合成验收ONE-QA。','看看这个新任务完成了没。','请翻译：独立合成验收 ONE-QA。','正文如下：独立新任务。','```text\n独立新任务\n```','> 独立新任务\n解释这段话。','不要独立合成验收，先讨论。','继续原任务，不重跑其他旧任务。','继续同一件，不复用旧成果。','继续刚才那个独立合成验收C，只修改这篇文章。','修改独立任务A的正文。'])assert.equal(independentTaskRequested(request),false,request);
});

test('a fresh task title binds only an explicit unquoted quoted-title field, never article headings or material',()=>{
 for(const request of ['独立合成验收。标题固定“ONE-QA-C”。','创建新任务，固定标题为「ONE-QA-C」。','全新任务。标题必须为 "ONE-QA-C"。'])assert.equal(independentTaskTitle(request),'ONE-QA-C',request);
 for(const request of ['独立新任务。正文如下：标题固定“OLD”。','独立新任务。引用：“标题固定「OLD」。”','独立新任务。\n> 标题固定“OLD”。','独立新任务。\n```text\n标题固定“OLD”。\n```','独立新任务。\n# 普通文章标题','继续原任务。标题固定“OLD”。','独立新任务，标题固定“FIRST”。标题固定“SECOND”。'])assert.equal(independentTaskTitle(request),undefined,request);
});
