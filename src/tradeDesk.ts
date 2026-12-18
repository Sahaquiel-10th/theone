import {candidates, type Candidate, type MarketId, type ProductId} from './tradeEvidence';
import type {SalesProduct} from './tradeDialogue';

export const markets = {uk: '英国', de: '德国'};
type Product = SalesProduct & {benchmarks: string[]; angle: string; question: string; enAngle: string; deAngle: string};
export const products: Record<ProductId, Product> = {
  air: {
    name: '空气净化器', en: 'Air purifier', de: 'Luftreiniger', model: 'A-320', spec: '320 m³/h · 42 W', moq: 200, leadDays: 28,
    benchmarks: ['桌面款', '卧室款', '大空间款'], angle: '把滤芯更换周期和单次成本放进选品表，让采购能比较整年的使用成本。',
    question: '滤芯能否随主机一起铺货？', enAngle: 'filter replacement options', deAngle: 'Optionen für Ersatzfilter',
  },
  heater: {
    name: '电热油汀', en: 'Oil-filled radiator', de: 'Ölradiator', model: 'R-20', spec: '2,000 W · 230 V', moq: 300, leadDays: 32,
    benchmarks: ['机械款', '数显款', '联网款'], angle: '用同功率的两款样机对比温控方式，询问采购更重视操作简便还是可编程定时。',
    question: '下个采暖季的样品评审何时截止？', enAngle: 'heating controls and a comparison sample', deAngle: 'Heizungssteuerung und Vergleichsmuster',
  },
  kettle: {
    name: '电热水壶', en: 'Electric kettle', de: 'Wasserkocher', model: 'K-17', spec: '1.7 L · 2,200 W', moq: 500, leadDays: 21,
    benchmarks: ['基础款', '双层款', '调温款'], angle: '准备一组容量相同、内胆和温控方式不同的样品，先问清买家要补的零售价位。',
    question: '采购更看重包装规格还是温控功能？', enAngle: 'temperature controls and packaging options', deAngle: 'Temperaturregelung und Verpackungsoptionen',
  },
};

export type Selection = {market: MarketId; product: ProductId};
export type Round = {date: string; prices: number[]};
export type Watch = {labels: string[]; rounds: Round[]; sample: boolean};
export const currency = (market: MarketId) => market === 'uk' ? '£' : '€';
const series: Record<ProductId, Record<MarketId, number[][]>> = {
  air: {uk: [[59,129,219],[59,119,215],[55,119,215],[55,99,229]], de: [[69,145,249],[69,139,249],[65,139,239],[59,149,235]]},
  heater: {uk: [[45,69,89],[49,69,99],[49,79,109],[45,85,109]], de: [[49,79,109],[55,79,119],[59,89,119],[55,89,139]]},
  kettle: {uk: [[18,34,55],[16,32,59],[16,35,55],[14,35,49]], de: [[22,39,65],[22,42,59],[19,39,59],[23,42,55]]},
};

export function demoWatch({market,product}: Selection): Watch {
  const dates = ['2026-11-27','2026-12-04','2026-12-11','2026-12-18'];
  return {labels: products[product].benchmarks, sample:true, rounds:series[product][market].map((prices,i)=>({date:dates[i],prices}))};
}

// The first two user-entered observations start an independent series. Never mix
// the sample curves or retail candidates into a user's price calculation.
export function parseWatch(input: string): Watch {
  const rows = input.trim().split(/\r?\n/).map(line=>line.split(/[,，\t]/).map(value=>value.trim()));
  const [header,...observations] = rows;
  const labels = header.slice(1);
  if(header.length!==4 || new Set(labels).size!==3 || labels.some(label=>!label||label.length>32)) throw Error('首行填日期和三个不同的型号名，用逗号或制表符分开。');
  if(observations.length<2 || observations.length>52) throw Error('请提供 2 至 52 期价格，每期一行。');
  const rounds = observations.map(([date,...values],i)=>{
    const day = new Date(date);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==date||i>0&&date<=observations[i-1][0])
      throw Error(`第 ${i+2} 行请用 YYYY-MM-DD 填写日期，按时间从早到晚排列。`);
    if(values.length!==3 || values.some(v=>!/^\d{1,7}(\.\d{1,2})?$/.test(v)||Number(v)<=0)) throw Error(`第 ${i+2} 行需填三个正数，最多两位小数，不带货币符号。`);
    return {date,prices:values.map(Number)};
  });
  return {sample:false,labels,rounds};
}
export function watchText(watch:Watch) {
  return [['日期',...watch.labels],...watch.rounds.map(r=>[r.date,...r.prices])].map(row=>row.join('\t')).join('\n');
}
export function comparison(watch:Watch,period:number) {
  const latest=watch.rounds[period], previous=watch.rounds[period-1];
  const changes=watch.labels.map((name,i)=>{
    const price=latest.prices[i],before=previous.prices[i];
    const delta=Math.round((price-before)*100)/100;
    const percent=100*delta/before;
    return {name,price,before,delta,percent,trend:!delta?'持平':(delta>0?'+':'−')+(Math.abs(percent)<0.05?'<0.1':Math.abs(percent).toFixed(1))+'%'};
  });
  const top=changes.reduce((best,row)=>Math.abs(row.percent)>Math.abs(best.percent)?row:best);
  const headline=!top.delta?'三个型号价格均持平':`${top.name}${top.delta>0?'涨幅':'降幅'}最大，较上期 ${top.trend}`;
  const advice=!top.delta?'对比上架和缺货情况，检查有没有新竞争者。':top.delta>0?'先核实上期是否处于促销期，再决定要不要推升级款。':'先核实是否有临时促销、换代清仓或套装差异，再调整报价。';
  return {latest,previous,changes,headline,advice};
}
export function outreach({market,product}:Selection, lead:Candidate) {
  const item=products[product];
  return market==='uk'
    ? `Subject: ${item.en} range review — ${item.model}\n\nHello ${lead.name} team,\n\nI noticed your ${item.en.toLowerCase()} range. Would you be open to reviewing a ${item.spec} model for your next buying cycle? We can share a one-page comparison covering ${item.enAngle}.\n\nCould you point me to the right category buyer and the next sample review date?\n\nBest regards,\n[Sales team]`
    : `Betreff: ${item.de} für Ihr Sortiment – ${item.model}\n\nGuten Tag liebes Team von ${lead.name},\n\nbei der Durchsicht Ihres Sortiments ist uns die Kategorie ${item.de} aufgefallen. Wäre ein Modell mit ${item.spec} für Ihre nächste Einkaufsrunde interessant? Wir senden Ihnen gern eine kurze Übersicht zum Thema ${item.deAngle}.\n\nAn wen dürfen wir uns wenden und bis wann benötigen Sie Muster?\n\nFreundliche Grüße\n[Vertriebsteam]`;
}

// No prices, buyer messages, uploads, contact details or private product specs.
export function publicResearch({market,product}:Selection,lead?:Candidate) {
  const item=products[product];
  const category=`${markets[market]}${item.name}（${market==='de'?item.de:item.en}）`;
  const brief=lead
    ? `请联网查找${lead.name} 在${category}品类的公开渠道信息。用官网商品页核对品类、品牌、实际销售方，再查这家企业的招商、供应商或采购合作页面。分别列出平台入驻和直接采购的证据，给出可公开访问的下一步入口和仍需询问的事项。不要猜测个人联系方式，不把商品陈列视作采购意向。`
    : `请联网查找${category}零售市场的公开资料。优先核对${candidates[market].map(c=>c.name).join('、')}的官网，记录具体型号、规格、销售方、当地含税标价和促销条件。只对比同款同口径的可核实历史价格。给出下次值得追踪的三个型号和需要核实的变化，别用挂牌价推断销量。`;
  return brief+'逐条列原网页链接和查阅日期，无法核实就写待核实。仅查公开网页，不读私有资料，不发信。';
}
