import {candidates, evidenceDate} from './tradeEvidence';
import {comparison,currency,markets,products,type Selection,type Watch} from './tradeDesk';

export function TradeReport({selection,watch,period}:{selection:Selection;watch:Watch;period:number}) {
  const {market,product}=selection, item=products[product], sign=currency(market);
  const {latest,previous,changes,headline,advice}=comparison(watch,period);
  return <article className="td-print">
    <header><b>ONE</b>　{markets[market]} / {item.name}　·　市场简报</header>
    <h2>{headline}</h2>
    <p>{previous.date} → {latest.date}　·　{watch.sample?'模拟价格，仅供演示':'手动录入，未经独立核实'}</p>
    <table><thead><tr><th>型号</th><th>上期</th><th>本期</th><th>变化</th></tr></thead>
      <tbody>{changes.map(row=><tr key={row.name}><th>{row.name}</th><td>{sign}{row.before}</td><td>{sign}{row.price}</td><td>{row.trend}</td></tr>)}</tbody>
    </table>
    <h3>建议核查</h3><p>{advice}{item.angle}</p>
    <h3>公开渠道样本</h3>
    <p>{evidenceDate} 查阅。仅说明同类商品陈列，价格与采购意向需另行核实。</p>
    {candidates[market].map(lead=><div key={lead.name}>
      <a href={lead.catalog[product].url} target="_blank" rel="noopener noreferrer">{lead.name} ↗</a>
      <span>{lead.catalog[product].fact}</span>
    </div>)}
    <h3>下次询问</h3><p>{item.question}</p>
  </article>;
}

// Only serialize the rendered report. React escapes pasted labels; the exported
// page has no scripts, app context, inputs, or externally loaded resources.
export function reportHtml(article:HTMLElement) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>ONE · 市场简报</title><style>
body{background:#edf2f5;color:#182b37;font:15px/1.65 system-ui,sans-serif;margin:0;padding:3vw}
article{box-sizing:border-box;max-width:840px;margin:auto;padding:clamp(20px,5vw,64px);background:white;overflow-wrap:anywhere}
header{font-weight:550;border-bottom:2px solid #264757;padding-bottom:16px}
header b{background:#f0cf48;padding:4px 10px;border-radius:6px;letter-spacing:.08em}
h2{font-size:clamp(22px,3.5vw,34px);line-height:1.3;margin:24px 0 4px}
h3{font-size:18px;margin:22px 0 4px}p{margin:4px 0 12px;color:#405764}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{padding:9px;text-align:right;border-bottom:1px solid #dae1e6}
tr>:first-child{text-align:left}thead{background:#eef3f6}
div{display:grid;grid-template-columns:minmax(100px,22%) 1fr;gap:10px;padding:9px 0;border-bottom:1px solid #dae1e6}
a{color:#156460;text-underline-offset:3px}div,table{break-inside:avoid}
@media print{@page{size:A4;margin:18mm}body,article{background:white;padding:0;font-size:11pt}h2{font-size:20pt}}
</style></head><body>${article.outerHTML}</body></html>`;
}
