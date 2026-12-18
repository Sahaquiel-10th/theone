import type {ReportDocument} from '../../server/reportDocument.js';

// A common synthetic brief, independent of layout, models, customers and keys.
// No billing, publishing or connector calls are involved in this fixture.
export const brief={
  project:'梧桐园区 · 午休的四十五分钟',audience:'园区运营负责人',
  purpose:'决定先办几场，比较总价和分项，确认下一步。请推荐四场并说明理由。',
  concept:'午间把园区会议室变成小工坊，先看一个月试办效果。',
  responsibility:'园区负责场地、招募及每周二确认报名名单。执行方负责物料、带课、签到和月末报告。',
  limits:'税费和额外设备待双方确认。首月复盘后再讨论是否续办。',
  time:'每周三 12:15–13:00，每场最多 30 人。',
  target:'到场率目标为 80%。分母只计报名确认者，现场临时报名另列。目标不构成业绩承诺。',
  costs:[
    {label:'单场',count:1,total:4800,items:{策划:1600,师资:2000,物料:1200,复盘:0}},
    {label:'四场',count:4,total:16000,items:{策划:2800,师资:8000,物料:3600,复盘:1600}},
    {label:'八场',count:8,total:28800,items:{策划:3600,师资:14400,物料:7200,复盘:3600}},
  ],
  currency:'人民币元。四场平均每场 4,000 元，较单次少 800 元。各档为备选，不叠加。',
};
const yuan=(n:number)=>n.toLocaleString('en-US')+' 元';
export function parkReport():ReportDocument{
  for(const row of brief.costs){
    if(Object.values(row.items).reduce((a,b)=>a+b,0)!==row.total)throw new Error('合成材料分项与合计不一致');
  }
  const main=brief.costs[1];
  return {
    version:2,kind:'proposal',focus:'comparison',title:'梧桐园区｜午休的四十五分钟',
    subtitle:'给园区运营负责人的活动提案 · 合成案例',
    summary:brief.concept+'建议先做四场。单场能观察报名意愿，四场可连续观察参与情况，再决定是否增加场次。'+brief.time,
    metrics:[
      {label:'四场合计',value:yuan(main.total)},
      {label:'平均每场',value:yuan(main.total/main.count)},
      {label:'到场率目标',value:'80%',note:'分母只计报名确认者。'},
    ],
    sections:[
      {title:'三种投入，先选验证范围',blocks:[
        {type:'table',headers:['场次','总价','平均每场','适用情况'],rows:brief.costs.map((c,i)=>
          [c.label,yuan(c.total),yuan(c.total/c.count),['先看报名和组织情况','观察连续参与，建议从这里开始','确认需求后再增加场次'][i]])},
        {type:'text',text:'三档为备选，费用不叠加。四场平均每场比单次少 800 元。八场的单场费用更低，同时需要更大的首次投入。'},
      ]},
      {title:'钱花在哪里',blocks:[
        {type:'table',headers:['场次','策划','师资','物料','复盘','合计'],
          rows:brief.costs.map(c=>[c.label,...Object.values(c.items).map(n=>n?yuan(n):'—'),yuan(c.total)])},
      ]},
      {title:'分工与复盘',blocks:[
        {type:'text',text:brief.responsibility+brief.limits},
        {type:'text',text:brief.target+'按场记录已确认报名人数和其中实际到场人数，若无人确认报名则不计算比率。'},
        {type:'callout',title:'请运营方确认',text:'确认是否先选四场、首场日期和可用场地，再安排报名。'},
      ]},
    ],
  };
}

type Pair=[string,string];
type Card={label:string;total:string;costs:Pair[]};
function figure(text:string){
  const value=text.trim().replace(/[¥￥,，\s元]/g,'');
  if(value==='—')return 0;
  return /^\d+(?:\.\d{1,2})?$/.test(value)?Number(value):NaN;
}
/** Compare the amounts the reader sees, independent of data-one-total metadata. */
export function matchingQuotes(cards:Card[],tables:Pair[][]){
  const entries=[...cards];
  for(const cells of tables){
    const label=cells.find(([head])=>head==='场次')?.[1];
    const total=cells.find(([head])=>head==='合计')?.[1];
    if(label&&total)entries.push({label,total,costs:cells.filter(([key])=>!['场次','合计'].includes(key))});
  }
  return brief.costs.filter(option=>{
    const found=entries.filter(row=>row.label.includes(option.label));
    if(found.length!==1)return false;
    const {total,costs}=found[0];
    if(figure(total)!==option.total||costs.reduce((n,[,value])=>n+figure(value??''),0)!==option.total)return false;
    return Object.entries(option.items).every(([key,amount])=>{
      const input=costs.filter(([label])=>label===key);
      return input.length===0?amount===0:input.length===1&&figure(input[0][1]??'')===amount;
    });
  }).length;
}
