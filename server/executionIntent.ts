/** Explicit restrictions in the current user message outrank old execution plans.
 * Deliberately narrow: “不执行之前的修改” is not a ban on a new read-only run. */
export function discussionOnly(text: string): boolean {
  // A space can precede an object (e.g. “不执行 Git 命令”). Only a
  // clause-ending restriction forbids the whole run, including read-only runs.
  return /(?:^|[，,、。；;：:\n]|\s)(?:本轮|现在|这次|先|暂时)?\s*(?:(?:只讨论|仅讨论|只回答|仅回答)|(?:不执行|不要执行|先不执行|暂不执行)(?=\s*(?:$|[，,、。；;：:])))/u.test(text)
    || /(?:^|[.;:\n])\s*(?:do not execute|do not run|answer only|discussion only)(?=$|[.;:,\s])/i.test(text);
}

function currentRequestSource(text:string){
  return text.split(/(?:正文|原文|引用|示例|材料|附件内容)(?:如下|内容)?\s*[:：]/u)[0]
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g,'')
    .replace(/^\s*>.*$/gm,'');
}
function currentRequest(text:string){
  return currentRequestSource(text).replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|'[^'\n]*'|`[^`]*`/g,'');
}

/** A capability question can describe an entire production pipeline. Only
 * the user's own final question counts, never a quoted task or its payload.
 * Keep explicit delivery requests and polite imperatives on the normal path. */
export function feasibilityQuestion(text:string):boolean {
  const request=currentRequest(text.normalize('NFKC')).replace(/‘[^’]*’|《[^》]*》/gu,'')
    .replace(/[^\S\n]/gu,'').trim();
  const question=request.replace(/[?。.!~]+$/u,'');
  // "是否完成" asks about status. "是否能够完成" asks about capability.
  const capability=/(是否能够|是否可以|是否能|能否|能不能|可不可以|能够|可以|能)(?:都|全部|完全)?(?:实现|做到|做得到|完成|落地|办到|跑通|做)(?:这(?:些|几[个项]|个)(?:任务|事情|功能|需求)?)?([呢吗么]?)$/u.exec(question);
  const possible=/(?:是否(?:可行|具备可行性)(?:呢|吗|么)?|可不可行|(?:可行|有可行性)[吗么])$/u.test(question);
  if(!possible&&!(capability&&(/否|不/u.test(capability[1])||/[吗么]/u.test(capability[2]))))return false;
  if(/(?:示例|例句|资料|数据|转写稿|客户原话|用户原话|原话|翻译|改写):/u.test(request))return false;
  if(/(?:请|帮我|帮忙|替我|为我|给我|麻烦)(?!你?(?:问|看|判断|评估|分析|说明|解释|说说|告诉|回答|确认))|立刻|马上|现在就|直接(?:做|执行|生成|交付)|立即/u.test(request))return false;
  return !/(?:^|[,。;:!?\n])(?:先|再|然后|顺便|同时|另外|继续|接着)?(?:动手|开工|执行|修改|改写|翻译|写|撰写|做一|做个|制作|生成|整理|筛选|创建|新建|保存|导出|交付|发送|发布|把[^,。;:!?\n]+(?:做成|写成|改成|保存|导出))/u.test(request);
}

function notionSaveStatusQuery(text:string):boolean {
  const request=currentRequest(text).trim();
  return /^[^。；;\n！？?]{0,120}(?:了[吗么]|了没(?:有)?)[？?。！!\s]*$/u.test(request)
    &&/\bnotion\b/iu.test(request)&&/(?:保存|写入|写到|写进|存到|存入)/u.test(request);
}

/** Remove declined effects, not their whole clause: “不创建，但保存” still
 * requests saving. Quoted/pasted instructions never supply an action here. */
export function coordinatorPositiveRequest(text:string){
  return currentRequest(text).replace(/(?<!不能|不得|并非|不是)(?:不要|不用|不必|不需要|无需|禁止|别|不)(?:再|重新|再次|另行|实际)?(?:创建|新建|生成|制作|修改|更新|编辑|写入|保存|导出|删除|安装|发送|发布|上传|下载|执行|运行|重跑|重发|重做|继续|回读)(?:(?:或|和|及|、)(?:创建|新建|生成|制作|修改|更新|编辑|写入|保存|导出|删除|安装|发送|发布|上传|下载|执行|运行|重跑|重发|重做|继续|回读))*/gu,'');
}

/** Read existing task metadata, never fresh files or a later requested edit.
 * This only removes execution tools; every actual task read remains scoped. */
export function existingTaskRecordReadRequested(text:string){
  const request=currentRequest(text);
  if(!/回执|(?:任务|事情).{0,12}(?:状态|进度|结果|记录)|(?:现有|已有).{0,8}记录/u.test(request))return false;
  const readOnly=/(?:^|[，,。；;\n])\s*(?:这里|本轮|现在|这次)?\s*(?:请|先)?(?:只|仅)(?:核对|查询|查看|读取|查|读|看|告诉我|回答|说明)/u.test(request)
    ||/回执[^。；;\n]{0,24}(?:什么状态|是什么|怎么样|是否|[吗么？?])/u.test(request);
  if(!readOnly)return false;
  const positive=coordinatorPositiveRequest(text)
    .replace(/(?:执行|运行|修改|保存|生成|创建)(?:回执|记录|结果|状态|进度|历史|次数)|已(?:保存|创建|生成|修改|写入)的/gu,'')
    .replace(/(?:是否|有没有|有无)(?:已经|已|曾经|曾|被|未|尚未)?(?:完成|创建|新建|生成|修改|更新|写入|保存|执行|运行)/gu,'');
  if(/(?:读取|打开|访问|核对|检查)[^，,。；;\n]{0,24}(?:本机|本地|磁盘|文件)|(?:本机|本地|磁盘)[^，,。；;\n]{0,24}(?:读取|打开|访问)/u.test(positive))return false;
  return !/创建|新建|生成|制作|修改|更新|编辑|改成|改为|做成|写入|保存|导出|删除|安装|发送|发布|上传|下载|执行|运行|重跑|重发|重做|继续|接着|开始|回读|(?:实际|重新|再次)(?:读取|核对)/u.test(positive);
}
/** A restriction on creating another task is not a ban on updating the
 * existing one. This classifies intent only; handlers still verify its ID. */
export function existingTaskActionRequested(text:string,boundTaskId?:string){
  const request=currentRequest(text);
  if(discussionOnly(request)||/先讨论|先不做|先别做|怎么做|如何做|能不能做|是否可以|假设|举例/.test(request))return false;
  const positive=coordinatorPositiveRequest(text).replace(/(?:不要|不用|不必|不需要|别)[^，,。；;\n]{0,60}/g,'');
  return Boolean(boundTaskId&&/继续|接着|修改|更新|补充|补一句|补齐|完善|重写|删去|删除/.test(positive))
    ||/(?:继续|接着)(?:处理|完成|修改|写|做)?(?:同一(?:件|个)|这(?:件|个)|原(?:来|先)?(?:的)?(?:任务|事情)|已有(?:的)?(?:任务|事情))|(?:修改|更新|修订|编辑|删去|删除|完善|补充)(?:当前|已有|原来|原|这(?:篇|件|个))[^，,。；;\n]{0,12}(?:任务|事情|正文|原文|页面|草稿|文章)/.test(positive);
}
export function coordinatorTaskIntent(text:string,boundTaskId?:string){
  const request=currentRequest(text),onlyAnswer=discussionOnly(request)||existingTaskRecordReadRequested(text)||notionSaveStatusQuery(text)||feasibilityQuestion(text);
  const creationBan=/(?:不要|不用|无需|不必|不需要|禁止|别|不)(?:再|重新)?(?:创建|新建|另建|新开|分派|建)(?:一个|新的|独立)?(?:任务|事情)|(?:don't|do not)\s+create\s+(?:a\s+)?task/i.test(request);
  const existingTaskOnly=!onlyAnswer&&creationBan&&existingTaskActionRequested(request,boundTaskId);
  return {answerOnly:onlyAnswer||creationBan&&!existingTaskOnly,existingTaskOnly};
}

/** Task identity comes from the current human request, never a read task's
 * old instructions. New articles/pages/files inside an existing task do not
 * imply a new task. Explicit server-owned recovery is handled separately. */
export function independentTaskRequested(text:string){
  const request=currentRequest(text),intent=coordinatorTaskIntent(text);
  if(intent.answerOnly||intent.existingTaskOnly||/^\s*(?:请|帮我)?(?:如果|假设|举例|例如|示例|解释|翻译|如何|怎么(?:创建|新建|判断|识别))/u.test(request))return false;
  const clauses=request.split(/[，,。；;！!？?\n]/u).filter(clause=>!/(?:不要|不用|无需|不必|不需要|禁止|别|不是|并非|不算)[^，,。；;\n]{0,24}(?:独立(?:的|新)?(?:任务|事情|合成验收)|全新(?:的)?任务|新的?任务)/u.test(clause));
  return clauses.some(clause=>/^\s*(?:(?:这是|本轮|这次|本次|我要|我想做|请|帮我|先|现在|发起|做|创建|新建|开始)\s*)*(?:(?:是|作为|一个|一项|一件|个)\s*)*(?:独立(?:的)?(?:本机|本地|云端)?(?:合成)?(?:全新|新)?(?:任务|事情|验收|测试)|全新(?:的)?(?:任务|事情))/u.test(coordinatorPositiveRequest(clause))
    ||/(?:这是|本轮是|这次是|本轮作为|这次作为)(?:一个|一项|一件)?新的?任务|(?:创建|新建|另建|新开|另开|另起)(?:一(?:个|项|件)|个)?(?:独立|全新|新)?(?:的)?(?:任务|事情)|^\s*新的?任务\s*[:：]/u.test(coordinatorPositiveRequest(clause))
    ||/(?:不要|不用|无需|禁止|别|不)(?:再)?(?:继续|接着|复用|沿用)(?:(?:或|和|及|、)(?:继续|接着|重跑|重做|复用|沿用))*(?:任何|此前的|之前的|以前的|原来的)?(?:旧的?|历史|之前的|此前的|以前的|原来的|上一个)(?:任务|事情)/u.test(clause));
}

/** Only an explicit quoted title field outside quoted/source material may
 * constrain a fresh task's title. Ordinary headings are not guessed here. */
export function independentTaskTitle(text:string):string|undefined{
  if(!independentTaskRequested(text))return;
  const source=currentRequestSource(text),visible=source.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|'[^'\n]*'|`[^`]*`/g,match=>' '.repeat(match.length)),titles:string[]=[];
  for(const field of visible.matchAll(/(?:^|[，,。；;！!？?\n])\s*(?:(?:本轮|这次|任务|文章)的?)?\s*(?:标题(?:固定|必须(?:固定)?|为|是)|固定标题)(?:为|是|[:：])?/gu)){
    const value=/^\s*(?:“([^”\n]+)”|「([^」\n]+)」|『([^』\n]+)』|"([^"\n]+)"|'([^'\n]+)'|`([^`\n]+)`)/u.exec(source.slice(field.index!+field[0].length));
    const title=value?.slice(1).find(value=>value!==undefined);
    if(title&&title===title.trim()&&title.length<=80)titles.push(title);
  }
  const unique=[...new Set(titles)];return unique.length===1?unique[0]:undefined;
}

/** Only a fresh read of the already bound document, not a status question or
 * an instruction to rerun a previous write. The caller still checks scope. */
export function freshDocumentReadRequested(text:string):boolean {
  if(discussionOnly(text)||/如果|假设|举例|(?:不要|别|不再|不用|不必|不需要|无需|不)(?:再|重新|再次|实际|继续)?(?:只读核对|回读|读取|核对)/.test(text))return false;
  return /^.{0,40}(?:只读核对|实际回读|重新回读|再次回读|(?:回读|读取)本任务)/u.test(text);
}

/** Narrow compatibility signal for a new task's explicitly named destination.
 * Never substitutes for connector ownership, writing grant or configured parent. */
export function notionWriteRequested(text:string):boolean {
  if(notionSaveStatusQuery(text))return false;
  // Payloads/quotations are not authority to write. This is intentionally a
  // narrow fallback; ambiguous language stays in chat instead of gaining tools.
  const request=text.split(/(?:正文|原文|引用|示例|材料|附件内容)(?:如下|内容)?\s*[:：]/u)[0]
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g,'')
    .replace(/^\s*>.*$/gm,'')
    .replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|'[^'\n]*'|`[^`]*`/g,'');
  if(discussionOnly(request)||/(?:解释|分析|翻译|改写|讨论|举例).{0,16}(?:命令|指令|句子|这句话)/u.test(request))return false;
  const clauses=request.split(/[，,。；;！!？?\n]/u).filter(c=>/\bnotion\b/i.test(c));
  if(clauses.some(c=>/(?:不要|不必|无需|不需要|不用|不能|别|不|暂不|先不).{0,16}(?:保存|写入|写到|写进|新建|创建)|只读|(?:do not|don't|never)\s+(?:save|write|create)/i.test(c)))return false;
  // A concrete polite action is not a tutorial request just because it says
  // “帮我看看怎么把这篇保存”. No object, quotation or hypothetical is inferred.
  if(clauses.some(c=>/帮我(?:看看)?(?:怎么|如何)?把(?:这(?:篇|份|段)|刚才|上述|上面)[^，,。；;\n]{0,60}(?:保存|存到|存入|写入)[^，,。；;\n]{0,24}\bnotion\b/iu.test(c)&&!/(?:如果|假设|举例|示例|教我|解释)/u.test(c)))return true;
  return clauses.some(c=>!/(?:如果|假设|举例|示例|比如|如何|怎么|是否|有没有|能不能|可不可以|要不要)|\b(?:if|example|how to|whether)\b/i.test(c)
    && /(?:保存|存|写入|写到|写进)[^，,。；;\n]{0,24}\bnotion\b|(?:在|往|向|到)(?:当前|已选(?:择)?|已授权|选定|选中|我选的|你选的|已有|已经|所选|的|\s)*\bnotion\b[^，,。；;\n]{0,24}(?:新建|创建|保存|写入|写一|写个)|\b(?:save|write|create)\b.{0,40}\b(?:to|in)\s+notion\b/i.test(c));
}

/** A picker is a destination preference, never permission to ignore an
 * explicit discussion-only or no-write instruction in the actual turn. */
export function notionWriteDeclined(text:string):boolean {
  const request=currentRequest(text);
  const action=notionWriteRequested(text);
  return discussionOnly(request)||notionSaveStatusQuery(text)||!action&&/(?:只|仅)(?:问|想知道|了解)|(?:有没有|是否有|只有|具备).{0,20}(?:写入|保存|创建).{0,8}权限|(?:写入|保存|创建).{0,8}权限.{0,12}[吗么呢？?]|(?:怎么|如何).{0,16}(?:授权|开通|配置)|(?:Notion|notion).{0,12}(?:支持|可以|能).{0,12}(?:保存|写入|创建).{0,8}[吗么？?]/u.test(request)
    ||!action&&/(?:如果|假设|举例|示例|教我|解释|如何|怎么|有没有|能不能|可不可以|要不要)/u.test(request)
    ||/\b(?:do not|don't|never)\s+(?:save|write)\b/iu.test(request)
    ||/(?:^|[，,。；;\n])\s*(?:本轮|这次|请|先)?(?:只读|只核对|只回读)/u.test(request)
    ||request.split(/[，,。；;\n]/u).some(clause=>/(?:不要|不用|别|不必|无需|不再|禁止|不)(?:再|继续|实际|自行)?(?:保存|存(?:到|进|入)?|写入|更新|同步)/u.test(clause)&&!/其他|其它|别的/u.test(clause))
    ||!action&&request.split(/[，,。；;\n]/u).some(clause=>/\bnotion\b/iu.test(clause)&&/(?:不要|不用|别|不必|无需|不再|禁止|不)[^，,。；;\n]{0,16}(?:新建|创建)/u.test(clause));
}

export function notionDestinationRequested(text:string,selected?:'chat'|'notion'):boolean {
  return !notionWriteDeclined(text)&&(selected==='notion'||notionWriteRequested(text));
}

/** A report about a missing save selects an existing result only after the
 * caller separately authorizes a new write. This never grants write access. */
export function notionMissingSaveFeedback(text:string):boolean {
  return /^(?:(?:这(?:篇|份|段)(?:文章|正文|原文|稿子)?)[，,\s]*)?(?:还|又|还是|好像)?(?:没|没有)(?:保存到|保存进|写到|写进|写入|存到|存入)\s*notion\s*(?:里面|里|中)?(?:啊|呀|呢|吗|么|吧)?[？?！!。\s]*$/iu.test(currentRequest(text).trim());
}

/** Select an already-authored result only when the human asks to preserve it.
 * This is not evidence that an earlier creative task was completed. */
export function notionSaveExistingRequested(text:string,selected?:'chat'|'notion'):boolean {
  if(!notionDestinationRequested(text,selected))return false;
  if(notionMissingSaveFeedback(text))return true;
  // Remove only explicitly declined actions, not the rest of their clause.
  // Bare “不改写/不重新生成” preserves the existing article just as “不要”
  // does; “不要重写但生成封面” still contains positive extra work and must
  // not take the save-only path. Double negatives remain conservative.
  const request=currentRequest(text),positive=request.replace(/(?<!不能|不得|并非|不是)(?:不要|不用|不必|不需要|无需|禁止|别|不)(?:再|重新|再次|另行)?(?:重写|改写|修改|润色|扩写|续写|完善|补齐|撰写|创作|写(?:一|个|篇|成)?|生成|制作|画(?:图|一|个|张|封面)?|导出|做成|查找|检索|搜索|查|发送|发布|分享|上传|下载|产出)/gu,'');
  const bareSave=/^(?:请|帮我|直接|就)?\s*(?:保存(?:到|进)?|存到|存入|写入)\s*notion(?:草稿)?(?:吧)?[。！!\s]*(?:(?:并|后)?(?:回读|核对)(?:正文|原文)?)?[。！？!?\s]*$/iu.test(positive.trim());
  return /(?:保存|存入|存到|写入|写到|写进)/u.test(positive)
    &&(bareSave||/(?:这(?:篇|份|段)|上述|上面|刚才|已经写|已写|现成|现有|原文|本文)/u.test(positive))
    &&!/(?:重写|改写|修改|润色|扩写|续写|重新(?:写|生成)|再写|完善|补齐|撰写|创作|写(?:一|个|篇|成)|(?:用|按|根据).{0,40}(?:写|生成)|生成|制作|画(?:图|一|个|张|封面)|导出|做成|查找|检索|搜索|发送|发布|分享|上传|下载|产出)/u.test(positive);
}
