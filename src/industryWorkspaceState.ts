export type CommerceWorkspaceKind='product_creative'|'image_edit'|'review_reply';
export type IndustryWorkspaceId='teaching'|'qianhui'|'trade'|CommerceWorkspaceKind;
export type IndustryCategory='all'|'teaching'|'commerce'|'content'|'trade';
export const primaryWorkspaceNavigation=[{id:'chat',label:'主页'},{id:'things',label:'任务'},{id:'features',label:'Skills'},{id:'workbenches',label:'行业工作台'},{id:'avatars',label:'分身'}] as const;
export const industryCategories=[{id:'teaching',label:'教育教学',description:'课程资料、课堂互动与作业批改'},{id:'commerce',label:'电商运营',description:'商品内容、图片修改与买家沟通'},{id:'trade',label:'制造与外贸',description:'市场跟踪、海外客户开发与销售接待'},{id:'content',label:'内容创作',description:'选题、口播和图文写作'}] as const;
export const industryWorkspaces:{id:IndustryWorkspaceId;category:Exclude<IndustryCategory,'all'>;name:string;description:string;materials:string;keywords:string}[]=[
  {id:'teaching',category:'teaching',name:'课程工作台',description:'知识问答、文字游戏、上传试卷与批改作业。课程资料单独管理，按需选择工具。',materials:'课前 · 课中 · 课后',keywords:'教学 教师工作台 老师 教育 教研 备课 课程 知识库 批改 作业 评分 测验 试卷 导学 研学 游戏'},
  {id:'trade',category:'trade',name:'外贸工作台',description:'跟踪海外价格，筛选潜在客户，用多语言销售分身模拟接待买家。',materials:'体验版 · 市场追踪 · 客户开发 · 销售分身',keywords:'出海 跨境 海外客户开发 市场分析 机会 报告 买家 分身 询盘 外贸 制造 贸易 品牌 全球 渠道'},
  {id:'product_creative',category:'commerce',name:'主图与标题',description:'放入商品图与卖点，准备商品主图和标题，检查后再使用。',materials:'商品原图 · 卖点与要求',keywords:'电商 商品 主图 标题 创意 产品 卖点 生成'},
  {id:'image_edit',category:'commerce',name:'小修小改',description:'围绕已有图片说明要改的地方，保留商品细节，查看修改结果。',materials:'已有图片 · 修改说明',keywords:'电商 图片 修改 局部 修图 小修小改 编辑'},
  {id:'review_reply',category:'commerce',name:'评价回复',description:'放入买家评价，结合商品与回复要求，准备可检查和复制的回复。',materials:'买家评价 · 商品信息与回复口吻',keywords:'电商 评价 回复 客服 售后 买家 差评 好评'},
  {id:'qianhui',category:'content',name:'千汇工作台',description:'从一个选题开始，写出口播、公众号文章或朋友圈。',materials:'选题策划 · 内容创作',keywords:'千汇 IP 创作 品牌 选题 口播 公众号 朋友圈 文案'},
];
export type IndustryDirectoryState={category:IndustryCategory;query:string;workspace:IndustryWorkspaceId|null;collection:'all'|'favorites'};
export const emptyIndustryDirectory=():IndustryDirectoryState=>({category:'all',query:'',workspace:null,collection:'all'});
export function filterIndustryWorkspaces(query:string,category:IndustryCategory,favorites?:readonly IndustryWorkspaceId[],catalog:readonly (typeof industryWorkspaces)[number][]=industryWorkspaces){const words=query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);return catalog.filter(entry=>(category==='all'||entry.category===category)&&(!favorites||favorites.includes(entry.id))&&words.every(word=>`${entry.name} ${entry.description} ${entry.materials} ${entry.keywords}`.normalize('NFKC').toLocaleLowerCase().includes(word)));}
export function industryDirectoryTransition(state:IndustryDirectoryState,action:{type:'open';workspace:IndustryWorkspaceId}|{type:'back'}|{type:'category';category:IndustryCategory}|{type:'query';query:string}):IndustryDirectoryState{
  if(action.type==='open')return industryWorkspaces.some(entry=>entry.id===action.workspace)?{...state,workspace:action.workspace}:state;
  if(action.type==='back')return {...state,workspace:null};
  if(action.type==='category')return {...state,workspace:null,category:action.category};
  return {...state,query:action.query};
}
export const industryDirectoryStorageKey=(scopeKey:string)=>`one-industry-location:v1:${encodeURIComponent(scopeKey)}`;
export function decodeIndustryDirectory(value:string|null,scopeKey:string):IndustryDirectoryState{try{const data=JSON.parse(value??'null') as {scopeKey?:string;state?:IndustryDirectoryState}|null,state=data?.state;if(data?.scopeKey!==scopeKey||!state||!['all','teaching','commerce','content','trade'].includes(state.category)||typeof state.query!=='string'||state.workspace!==null&&!industryWorkspaces.some(entry=>entry.id===state.workspace)||state.collection!==undefined&&!['all','favorites'].includes(state.collection))return emptyIndustryDirectory();return {category:state.category,workspace:state.workspace,query:state.query.slice(0,200),collection:state.collection??'all'};}catch{return emptyIndustryDirectory();}}
export const encodeIndustryDirectory=(state:IndustryDirectoryState,scopeKey:string)=>JSON.stringify({scopeKey,state});
