// All type, drawing and colour are local to the file. No font, image or script downloads.
export const reportStyle = `
*{box-sizing:border-box}
[hidden]{display:none!important}
.ink{--dark:#152b4a;--accent:#244f90;--tint:#eaf0fa;--mark:#fac879}
.tide{--dark:#103c40;--accent:#006b62;--tint:#e4f3ef;--mark:#9de5c6}
.plum{--dark:#402643;--accent:#853864;--tint:#f8ebf1;--mark:#f9afbf}
.earth{--dark:#4b3023;--accent:#97451f;--tint:#f9eddf;--mark:#ffc278}
:root{--text:#1a2632;--muted:#59636b;--line:#d6dddf;--paper:#fff;--serif:"Songti SC","STSong","Noto Serif CJK SC",SimSun,serif}
body{margin:0;background:var(--paper);color:var(--text);font:16px/1.8 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft Yahei",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.wrap{width:min(90%,1120px);margin:auto}
h1,h2,h3,p,ul,ol,dl,dd,figure{margin:0}
h1,h2,h3{line-height:1.4;text-wrap:balance}
h1{font-size:clamp(30px,4vw,48px);letter-spacing:-.025em;line-height:1.27;color:var(--dark)}
h2{font-size:clamp(22px,2.2vw,28px);color:var(--dark)}
h3{font-size:1.08em;margin-bottom:.3em}
p,li,td,th,summary,footer{white-space:pre-line}
header .wrap{position:relative;padding:clamp(40px,6vw,74px) 0 40px}
.subject{display:block;color:var(--accent);font-size:16px;font-family:inherit;margin-bottom:12px;font-weight:650;letter-spacing:.04em}
.proposal .subject{color:var(--mark)}
.sub{color:var(--muted);margin-top:12px;font-size:1.05em}
.lead{font-size:clamp(17px,1.6vw,20px);line-height:1.8;margin-top:24px;max-width:52em}
header img{display:block;max-width:100%;max-height:460px;object-fit:contain;margin:32px auto 0}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));gap:24px;margin-top:40px}
dl div{padding-top:16px;border-top:2px solid var(--accent)}
dt,.note{color:var(--muted);font-size:14px}
dd{font-size:clamp(22px,2.7vw,38px);font-weight:650;line-height:1.3;color:var(--accent);margin-top:6px}
.note{font-weight:400;line-height:1.6}
.layout{padding-bottom:10vh}
nav{display:flex;flex-wrap:wrap;gap:4px 22px;padding:16px 0;border-bottom:1px solid var(--line);line-height:1.5}
a{display:flex;align-items:baseline;gap:9px;text-decoration:none;font-weight:550;font-size:14px;color:var(--text);padding:9px 0}
a span,.heading span,.steps li>span{color:var(--accent);font-family:ui-monospace,monospace;letter-spacing:.05em;font-size:.85em}
a:hover{color:var(--accent);text-decoration:underline;text-underline-offset:5px}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
section{padding:40px 0;scroll-margin-top:24px}
section+section,footer{border-top:1px solid var(--line)}
section:focus{outline:0}
.heading{display:flex;align-items:baseline;gap:14px;margin-bottom:20px}
.heading span{font-size:1em;font-weight:600}
.abstract{font-size:1.08em;margin-bottom:20px}
.blocks>*+*{margin-top:18px}
ul{padding-left:1.25em}
ul li+li{margin-top:.5em}
li::marker{color:var(--accent)}
aside,footer{background:var(--tint);padding:22px 26px;color:var(--dark)}
aside{border-left:3px solid var(--accent)}
footer{font-size:1.1em;font-weight:550}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin:24px 0 0;font-size:14px;color:var(--muted)}
.actions span[role]{color:var(--accent);font-weight:600}
button,select{color:var(--accent);border:1px solid var(--line);background:var(--paper);font:inherit;line-height:1.5;font-weight:550;border-radius:6px;cursor:pointer;min-height:40px;padding:6px 14px}
button:first-of-type{margin-left:auto}
button:hover,select:hover{background:var(--tint);border-color:var(--accent)}
button:disabled{cursor:default;color:var(--muted);background:transparent;border-color:var(--line)}
details{border-block:1px solid var(--line)}
details+details{border-top:0;margin-top:0}
summary{display:flex;align-items:center;gap:14px;list-style:none;cursor:pointer;padding:20px 0;line-height:1.6}
summary::-webkit-details-marker{display:none}
summary:after{content:"+";margin-left:auto;align-self:center;color:var(--accent);font:24px/1 monospace}
details[open] summary:after{content:"−"}
summary:hover,details[open] summary{color:var(--accent)}
details p{padding:0 0 22px}
summary small{flex:none;font-size:12px;letter-spacing:.02em;font-weight:600;border-radius:4px;padding:4px 9px;color:#215d56;background:#e3f2ef}
[data-level=high] small{color:#922f26;background:#fbe9e3}
[data-level=medium] small{color:#79501e;background:#faf0db}
.table{overflow:auto}
table{border-collapse:collapse;width:100%;text-align:left;font-size:.96em;line-height:1.65}
th,td{padding:14px 18px;border-bottom:1px solid var(--line);min-width:6em;vertical-align:top}
th{background:var(--tint);color:var(--dark);font-weight:600}
td:first-child{font-weight:550}
tbody tr:hover{background:#8080800a}
figure>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);align-items:baseline;gap:6px 18px;margin-block:16px;background:linear-gradient(var(--tint),var(--tint)) left bottom/100% 8px no-repeat}
figure i{grid-column:1/-1;height:8px;background:var(--accent)}
figure strong{color:var(--accent)}
ol{list-style:none;padding:0}
.timeline li{display:grid;grid-template-columns:minmax(100px,28%) 1fr;gap:22px;position:relative;padding:0 0 26px 28px}
.timeline li:before{position:absolute;left:0;top:.4em;content:"";width:10px;height:10px;border:2px solid var(--accent);border-radius:50%;background:var(--paper);z-index:1}
.timeline li:not(:last-child):after{position:absolute;content:"";top:1em;bottom:-1em;left:6px;width:2px;background:var(--line)}
.timeline li:last-child{padding-bottom:0}
.timeline b{color:var(--accent);font-size:.95em}
.steps li,.check{display:flex;align-items:baseline;gap:16px}
.steps li{padding-block:10px}
.steps li+li{border-top:1px solid var(--line)}
.check{flex:1;cursor:pointer;padding-block:4px;align-items:flex-start}
.check input{margin:4px 0 0;flex:none;accent-color:var(--accent);width:20px;height:20px}
.check input:checked+span{color:var(--muted);text-decoration:line-through}
/* A decision brief, with a full-bleed cover and two-column reading rhythm. */
.proposal header{background:var(--dark);color:white;position:relative;overflow:hidden;isolation:isolate}
.proposal header:after,.proposal header:before{content:"";position:absolute;border-radius:50%;z-index:-1}
.proposal header:after{width:clamp(300px,44vw,700px);aspect-ratio:1;left:73%;top:-12%;background:repeating-radial-gradient(circle,transparent 0 11px,var(--mark) 11.5px 12px);opacity:.26;mask-image:linear-gradient(115deg,transparent 10%,black 85%)}
.proposal header:before{width:27px;height:27px;background:var(--mark);top:18%;right:10%}
.proposal .intro{max-width:83%}
.proposal h1,.proposal h2{font-family:var(--serif);letter-spacing:.01em}
.proposal h1{color:white;font-size:clamp(30px,4.1vw,56px)}
.proposal header .wrap{padding-block:clamp(46px,6vw,86px)}
.proposal h1:before{content:"";display:block;width:52px;height:4px;background:var(--mark);margin-bottom:28px}
.proposal .lead{max-width:40em;color:#f3f6fa}
.proposal .sub,.proposal dt,.proposal .note{color:#eef1f4}
.proposal dl div{border-color:#ffffff60}
.proposal dd:not(.note){color:var(--mark)}
.proposal .heading{display:block}
.proposal .heading span{display:block;line-height:1;margin-bottom:14px;font:italic 26px/1 Georgia,serif}
.proposal section{display:grid;grid-template-columns:27% minmax(0,1fr);gap:6%;padding:52px 0}
.proposal table th{background:var(--dark);color:white}
/* Findings, with the chapter index separate from evidence. */
.report header{border-top:7px solid var(--accent);border-bottom:1px solid var(--line);background:linear-gradient(115deg,var(--tint),transparent 80%)}
.report header .wrap{padding-top:46px}
.report .lead{font-weight:500;max-width:48em}
.report .layout:has(nav){display:grid;grid-template-columns:21% minmax(0,1fr);gap:7%}
.report nav{display:block;align-self:start;position:sticky;top:16px;padding:28px 0 0;max-height:calc(100vh - 40px);overflow:auto;border:0}
.report nav a{border-bottom:1px solid var(--line);padding-block:14px}
.report .actions{margin-top:32px}
.report .heading span{display:none}
.body .actions{margin:16px 0 18px}
/* Field instructions, optimized for checking off actions on a phone. */
.guide{--paper:#fffdf8;--line:#e1dcd3}
.guide .wrap{max-width:820px}
.guide header .wrap{border-top:8px solid var(--accent);padding-top:46px;padding-bottom:26px}
.guide .lead{background:var(--tint);padding:18px 24px;border-radius:4px;color:var(--dark)}
.guide .heading{align-items:center}
.guide .heading span{border-radius:50%;background:var(--accent);color:white;flex:none;display:grid;place-items:center;width:38px;height:38px;font-size:15px}
.guide .steps li>span{display:none}
.guide .check{padding:8px 4px}
.guide .check:hover{background:var(--tint)}
.guide .actions{padding-bottom:14px;border-bottom:1px dashed var(--line)}
.guide details{border-radius:6px;background:var(--tint);padding:0 20px;border:none}
.guide details+details{margin-top:10px}
@media(max-width:800px){
 .proposal section,.report .layout:has(nav){display:block}
 .report nav{display:flex;position:static;padding:16px 0;border-bottom:1px solid var(--line);max-height:none}
 .report nav a{border:0;padding:9px 0}
 .proposal .heading{display:flex;gap:14px}
 .proposal .heading span{margin:0;font-size:22px}
 .proposal .intro{max-width:96%}
 .proposal header:before{width:16px;height:16px;top:10%}
 .proposal header:after{opacity:.17}
 .proposal section,section{padding:32px 0}
}
@media(max-width:560px){
 .wrap{width:89%}
 header .wrap,.guide header .wrap,.report header .wrap{padding-block:32px 24px}
 .proposal header .wrap{padding-block:36px}
 .lead,.guide .lead{font-size:16px;margin-top:16px}
 dl{grid-template-columns:repeat(auto-fit,minmax(min(126px,100%),1fr));gap:18px;margin-top:24px}
 dl div{padding-top:10px}
 .timeline li{display:block;padding-left:24px}
 .timeline h3{margin-top:4px}
 nav{gap:0 16px}
 .table{font-size:.95em}
 td,th{padding:10px;min-width:5.5em}
 .guide .lead,aside,footer{padding:16px}
 .actions,summary{gap:10px}
 .steps li,.check{gap:12px}
 .guide details{padding-inline:14px}
}
@media screen and (max-width:650px){
 .wide thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .wide table,.wide tbody,.wide tr{display:block}
 .wide tr+tr{margin-top:16px}
 .wide td{display:grid;grid-template-columns:34% minmax(0,1fr);gap:12px;padding:10px 8px}
 .wide td:first-child{background:var(--tint)}
 .wide td:before{content:attr(data-label);font-weight:600;color:var(--dark)}
}
@media print{
 @page{margin:15mm 14mm}
 body{font-size:10.5pt;background:white}
 .wrap{width:100%}
 nav,.actions,.proposal header:before,.proposal header:after,summary:after{display:none!important}
 .layout,.report .layout:has(nav),.proposal section,.proposal .heading,main section[hidden],details[hidden]{display:block!important;padding-bottom:0}
 header,.proposal header,.report header{color:black;background:white;border-bottom:2px solid var(--dark)}
 header .wrap,.proposal header .wrap,.guide header .wrap,.report header .wrap{padding:0 0 18px}
 header *,th,.proposal table th,.guide .heading span{color:black!important}
 .proposal h1:before{display:none}
 .proposal .lead{text-wrap:balance}
 .proposal h1,h1{font-size:23pt}
 h2{font-size:16pt}
 h1,h2,h3,.heading,summary{break-after:avoid}
 dl div,tr,.timeline li,.steps li,details,aside,footer{break-inside:avoid}
 section,.proposal section{padding-top:20px}
 .heading{margin-bottom:12px;break-inside:avoid;page-break-inside:avoid}
 .table{overflow:visible}
 table{table-layout:fixed;font-size:9pt}
 th,td{min-width:0;padding:5pt}
 .check input:checked+span{text-decoration:none;color:inherit}
 figure,.proposal table th,.guide .heading span{print-color-adjust:exact;-webkit-print-color-adjust:exact}
 .proposal table th,.guide .heading span{background:var(--tint)}
 details::details-content{display:block;content-visibility:visible}
}`;
