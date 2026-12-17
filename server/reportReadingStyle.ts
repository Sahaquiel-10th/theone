// Only included for reader-edition files. The original print and mobile
// stylesheet stays untouched for previously delivered work.
export const readingStyle=`
:root{scroll-padding-top:18px;scroll-padding-bottom:88px}
body:has(#progress,#restore-filter){padding-bottom:62px}
.steps li>span:first-child,.heading>span{flex:none;white-space:nowrap}
.steps li>p{min-width:0;flex:1}
.guide:has([data-focus="reference"]) .steps li>span{display:inline}
header [class],.layout,.layout>*{min-width:0}
header[data-focus] .intro{max-width:100%}
header .lead{max-width:37em;line-height:1.68}
header .sub{font-size:15px}
header .shortcuts{display:flex;align-items:center;gap:10px 18px;flex-wrap:wrap;margin-top:22px}
.shortcuts a,.shortcuts select,#chapters{font:inherit;font-size:15px;font-weight:600;line-height:1.4;min-height:44px;padding:10px 13px;border-radius:8px}
.shortcuts a{border:1px solid currentColor;color:var(--accent);display:inline-flex;align-items:center}
.shortcuts a:hover{text-decoration:underline;text-underline-offset:4px}
.shortcuts a:first-child,.shortcuts select:first-child{background:var(--accent);border-color:var(--accent);color:white}
.shortcuts select{max-width:100%;min-width:0;flex:1;max-inline-size:min(100%,22em);text-overflow:ellipsis}
#chapters{display:none}
.reading-target:not(input){outline:3px solid var(--accent);outline-offset:4px}
tr.reading-target td,.timeline li.reading-target{background:var(--tint)}
.reading-target:has(input),.table.reading-target{outline-offset:2px}
.timeline li:focus,details:focus-within{scroll-margin:18px}
header img{grid-column:1/-1}
[tabindex="-1"]{scroll-margin-top:20px}
.proposal header:before,.proposal header:after{display:none}
.proposal header .wrap{padding-block:clamp(38px,4.6vw,70px)}
.proposal header:has(.comparison) .wrap{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(280px,1fr);column-gap:6%;align-items:center}
.proposal .shortcuts a{color:white;border-color:#ffffff73}
.proposal .shortcuts a:first-child{background:var(--mark);border-color:var(--mark);color:var(--dark)}
.proposal header :focus-visible{outline-color:var(--mark)}
.proposal header h1{font-size:clamp(30px,3.65vw,53px);letter-spacing:-.025em;line-height:1.25}
.proposal h1:before{display:none}
.proposal .subject{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;letter-spacing:.015em}
header:has(.comparison) .wrap,header[data-focus="findings"] .wrap{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(275px,1fr);column-gap:6%;align-items:center}
header .intro:only-child,header .intro:has(+img),header:has(.milestones) .intro{grid-column:1/-1}
header:has(.comparison) dl{grid-column:1/-1}
.comparison{padding:18px 26px 10px;background:var(--tint);color:var(--dark);border-radius:12px}
.comparison a,.comparison>div{display:grid;grid-template-columns:1fr 1fr;align-items:baseline;gap:14px;padding:13px 0;line-height:1.5}
.comparison a{font-size:16px;color:inherit;border-top:1px solid color-mix(in srgb,var(--dark) 20%,transparent)}
.comparison a:hover,.milestones a:hover{color:var(--accent)}
.comparison>div{font-size:14px;padding-top:0;color:var(--accent)}
.comparison strong,.comparison b:last-child{text-align:right;font-variant-numeric:tabular-nums}
.comparison strong{font-size:clamp(17px,1.5vw,23px);font-weight:650}
.proposal header .comparison :focus-visible{outline-color:var(--accent)}
.milestones{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));margin-top:28px}
.milestones a{display:block;position:relative;border-top:1px solid currentColor;padding:18px 16px 6px 0;color:var(--accent)}
.milestones a:before{content:"";position:absolute;top:-5px;left:0;width:9px;height:9px;border-radius:50%;background:currentColor}
.milestones a span{display:block;font:inherit;color:inherit;margin-bottom:4px}
.milestones a strong{font-size:17px}
.proposal .milestones a{color:var(--mark)}
.proposal .milestones a strong{color:white}
.proposal section:has(.wide){display:block}
.proposal section:has(.wide) .heading{display:flex;gap:16px}
.proposal section:has(.wide) .heading span{margin:0}
.proposal section:has(.wide) .heading h2{flex:1}
.report header{border:0;border-bottom:1px solid var(--line);background:var(--tint)}
.report header .wrap{padding-block:40px}
.report header[data-focus="findings"] dl{margin:0;display:flex;flex-direction:column;gap:0}
.report header[data-focus="findings"] dl div{border-top:1px solid color-mix(in srgb,var(--dark) 28%,transparent);padding:12px 0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 14px;align-items:center}
.report header[data-focus="findings"] dl div:first-child{border:0}
.report header[data-focus="findings"] dl dt{font-size:15px;color:var(--dark);font-weight:550}
.report header[data-focus="findings"] dl .note{grid-column:1/-1}
.report header[data-focus="findings"] dd{margin:0}
.report header[data-focus="findings"] dd:not(.note){text-align:right;font-size:clamp(20px,2.25vw,32px);font-variant-numeric:tabular-nums}
.report .layout:has(nav){gap:5%}
.report .actions{margin-top:20px}
.guide header .wrap{padding-block:24px 18px;border-top:0}
.guide header .subject{margin-bottom:6px}
.guide header .lead{margin-top:16px;padding:13px 18px;max-width:none}
.guide header .shortcuts{gap:10px;margin-top:12px}
.guide .shortcuts select{flex-basis:160px}
.guide dl{margin-top:18px}
.guide dl div{padding-top:9px}
.guide dd:not(.note){font-size:23px}
.guide .layout{padding-bottom:40px}
.guide .actions{margin-top:13px}
.guide .check{min-height:46px}
.guide .steps li{padding-block:6px}
.guide #undo{margin:0}
#restore-filter,#progress{position:fixed;inset:auto 0 0;z-index:3;background:var(--paper);border-top:1px solid var(--line);display:flex;gap:16px;justify-content:center;align-items:center;padding:10px 4% calc(10px + env(safe-area-inset-bottom));color:var(--accent);font-size:14px;font-weight:600}
#progress progress{flex:1;max-width:500px;min-width:12px;height:9px;accent-color:var(--accent)}
#progress button,#restore-filter button{margin:0}
body:has(#restore-filter:not([hidden])) #progress{display:none}
header[data-focus="reference"]:not(:has(dl,img)) .intro{max-width:46em}
@media screen and (min-width:801px){
  body:has(header[data-focus="reference"]:not(:has(dl,img))):not(:has(.wide)) .wrap{max-width:860px}
  .proposal:has(header[data-focus="reference"]) section{display:block}
  .proposal:has(header[data-focus="reference"]) .heading{display:flex;gap:16px}
  .proposal:has(header[data-focus="reference"]) .heading span{margin:0}
  .proposal header[data-focus="milestones"]{background:var(--tint);color:var(--dark)}
  .proposal header[data-focus="milestones"] :is(h1,.lead,.milestones a strong){color:var(--dark)}
  .proposal header[data-focus="milestones"] :is(.sub,dt,.note){color:var(--muted)}
  .proposal header[data-focus="milestones"] :is(.subject,.milestones a,dd:not(.note)){color:var(--accent)}
  .proposal header[data-focus="milestones"] dl div{border-color:var(--accent)}
  .proposal header[data-focus="milestones"] :focus-visible{outline-color:var(--accent)}
  .proposal header[data-focus="milestones"] .shortcuts a:first-child{color:white;background:var(--accent);border-color:var(--accent)}
}
@media (max-width:800px){
  header:has(.comparison) .wrap,.proposal header:has(.comparison) .wrap,header[data-focus="findings"] .wrap{display:block}
  .comparison{margin-top:24px}
  #chapters:not([hidden]){display:flex;justify-content:space-between;align-items:center;width:100%;background:none;border-width:0 0 1px;border-radius:0;padding-inline:0;color:var(--dark)}
  #chapters:after{content:'收起';font-size:14px;color:var(--accent)}
  #chapters[aria-expanded=false]:after{content:'展开'}
  .layout nav.folded{display:none}
  .layout nav a{min-height:42px}
  .report header[data-focus="findings"] dl{margin-top:20px}
  .report header[data-focus="findings"] dl div{grid-template-columns:26% 25% minmax(0,1fr);gap:10px;padding:8px 0}
  .report header[data-focus="findings"] dl .note{grid-column:3}
  .report header[data-focus="findings"] dd:not(.note){text-align:left}
  .layout section,.proposal section{padding:28px 0}
}
@media (max-width:560px){
  .wrap{width:90%}
  .proposal header .wrap,.report header .wrap,.guide header .wrap{padding-block:22px 16px}
  .intro h1,.proposal header h1{font-size:27px;line-height:1.34}
  header .subject{font-size:15px;margin-bottom:5px}
  header .sub{font-size:14px;line-height:1.55;margin-top:5px}
  header .lead,.guide header .lead{margin-top:12px;line-height:1.65}
  .guide header .lead{padding:10px 12px}
  .comparison{display:none}
  .milestones{display:none}
  header .shortcuts,.guide header .shortcuts{gap:8px;margin-top:15px}
  .shortcuts a,.shortcuts select{padding:8px 10px;font-size:14px}
  .shortcuts select{font-size:16px}
  .guide .shortcuts select{flex-basis:136px}
  .report header[data-focus="findings"] dl div{grid-template-columns:25% 24% minmax(0,1fr);gap:9px}
  .report header[data-focus="findings"] dl dt,.report header[data-focus="findings"] .note{font-size:13px;line-height:1.5}
  .report header[data-focus="findings"] dd:not(.note){font-size:18px}
  .guide dl,.proposal dl{margin-top:16px;gap:10px 16px}
  dl div,.guide dl div{padding-top:6px}
  dt,dd.note{font-size:13px;line-height:1.45}
  dd,.guide dd:not(.note){margin-top:3px;font-size:19px}
  .layout section,.proposal section{padding:22px 0}
  .layout .heading{margin-bottom:12px;gap:10px}
  .layout h2{font-size:20px}
  .guide .heading span{width:30px;height:30px;font-size:14px}
  .actions{gap:8px 10px;font-size:13px}
  .actions button,.actions select{font-size:14px;padding:6px 9px;min-height:40px}
  .actions button:first-of-type{margin-left:0}
  .actions #reset{margin-left:auto}
  #progress,#restore-filter{gap:10px;font-size:13px}
  .table td,.table th{font-size:15px;line-height:1.55;padding:9px 8px}
  .wide td{grid-template-columns:30% minmax(0,1fr);gap:10px}
  .wide td:first-child{color:var(--dark)}
  .wide tr+tr{margin-top:12px}
}
@media print{
  body:has(#progress,#restore-filter){padding-bottom:0}
  #chapters,#progress,#restore-filter,.shortcuts,.comparison,.milestones{display:none!important}
  header:has(.comparison) .wrap,.proposal header:has(.comparison) .wrap,header[data-focus="findings"] .wrap{display:block}
  .proposal h1,.proposal h2{font-family:inherit}
  header .wrap,.proposal header .wrap,.guide header .wrap,.report header .wrap{padding:0 0 14px}
  .report header[data-focus="findings"] dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:12px}
  .report header[data-focus="findings"] dl div{display:block;padding:0;border:0}
  .report header[data-focus="findings"] dd:not(.note){text-align:left;font-size:16pt}
  .reading-target{outline:none!important}
  tr.reading-target td,.timeline li.reading-target{background:none}
}
`;
