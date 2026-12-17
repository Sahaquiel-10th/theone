import { useEffect, useState } from "react";
import type { api as Api } from "./oneApi";
import type { OfficialFeatureRecord, OfficialFeatureValues } from "../server/officialFeatures";
import { Pagination, SettingsDialog,SearchPicker } from "./SettingsControls";
import {featureCategories} from '../server/featureCategories';
import { FeatureBuilder, FeatureTrial } from "./FeatureBuilder";
import { FeatureRelease } from "./FeatureRelease";
import {OneSkillLibrary} from './OneSkillLibrary';
import {PublicCommercePolicyPanel} from './PublicServicePanels';
import {DiscoveryMetadataEditor} from './DiscoveryMetadataEditor';

type Row={id:string;name:string;author:string;status:string;version:number;releaseVersion?:number;hasChanges:boolean};
type Detail=OfficialFeatureRecord & {total:number};
const initial:OfficialFeatureValues={name:"",description:"",author:"ONE",instructions:"",limitations:"",integration:"question_answer"};
const status:Record<string,string>={draft:"草稿",approved:"配置已认定",paused:"已停用"};
export function OfficialFeaturePanel({api}:{api:typeof Api}){
  const [data,setData]=useState<{items:Row[];total:number}>({items:[],total:0}),[q,setQ]=useState(""),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0),[selected,setSelected]=useState<string|null>(null),[error,setError]=useState("");
  const [library,setLibrary]=useState(false);
  useEffect(()=>{let live=true;void api<typeof data>(`/api/admin/official-features?page=${page}&q=${encodeURIComponent(q)}`).then(d=>{if(live)setData(d);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[api,page,q,refresh]);
  return <section className="official-feature-admin"><header className="section-toolbar"><h3>官方智能体</h3><button type="button" onClick={()=>setLibrary(true)}>ONE 内置功能</button><button className="primary" type="button" onClick={()=>setSelected("")}>＋ 新增功能</button></header>
    {library?<SettingsDialog title="添加 ONE 内置功能" onClose={()=>setLibrary(false)}><OneSkillLibrary api={api} onInstalled={()=>setRefresh(n=>n+1)}/></SettingsDialog>:null}
    <PublicCommercePolicyPanel api={api}/>
    <input type="search" aria-label="搜索官方功能" placeholder="搜索名称、作者或标识" value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}/>
    <div className="settings-choice-list">{data.items.map(r=><button type="button" key={r.id} onClick={()=>setSelected(r.id)}><span><strong>{r.name}</strong><small>{r.author} · {status[r.status]}{r.version?` · v${r.version}`:""}{r.releaseVersion?` · 已上架 v${r.releaseVersion}`:' · 未上架'}{r.hasChanges?" · 草稿有修改":""}</small></span><span>配置</span></button>)}</div>
    {data.total>10?<Pagination page={page} total={data.total} onChange={setPage}/>:null}{error?<p role="alert">{error}</p>:null}
    {selected!==null?<SettingsDialog title={selected?"官方功能配置":"新增官方功能"} onClose={()=>setSelected(null)}><FeatureEditor key={selected} api={api} featureId={selected} onChanged={()=>setRefresh(n=>n+1)}/></SettingsDialog>:null}
  </section>;
}
export function FeatureEditor({api,featureId,onChanged}:{api:typeof Api;featureId:string;onChanged:()=>void}){
  const [id,setId]=useState(featureId),[saved,setSaved]=useState(!!featureId),[detail,setDetail]=useState<Detail>(),[values,setValues]=useState<OfficialFeatureValues>(initial),[evidence,setEvidence]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[page,setPage]=useState(1);
  const [history,setHistory]=useState<Detail>();
  const [companyId,setCompanyId]=useState(""),[companies,setCompanies]=useState<{id:string;name:string}[]>([]);
  useEffect(()=>{let live=true;void api<{items:{id:string;name:string}[]}>("/api/admin/companies").then(r=>{if(live)setCompanies(r.items);}).catch(()=>{});return()=>{live=false;};},[api]);
  const [imported,setImported]=useState<{files:string[];warnings:string[]}>();
  async function uploadSkill(file:File){
    if(file.size>2*1024*1024){setNotice('skill 文件不能超过 2MB');return;}
    setBusy(true);setNotice('');
    try{const body=new FormData();body.append('file',file);
      const result=await api<{values?:OfficialFeatureValues;name:string;description:string;instructions:string;skillAttribution:string;files:string[];warnings:string[]}>('/api/admin/official-features/imports/preview',{method:'POST',body});
      setValues(result.values?{...result.values,modelId:values.modelId}:{...values,name:result.name,description:result.description,instructions:result.instructions,skillAttribution:result.skillAttribution,author:'待填写原作者'});setImported(result);
      setNotice('已填入编辑区，请填写作者、使用边界并检查依赖，然后保存草稿。');
    }catch(e){setNotice(e instanceof Error?e.message:'导入失败');}finally{setBusy(false);}
  }
  useEffect(()=>{if(!featureId)return;let live=true;void api<Detail>(`/api/admin/official-features/${featureId}`).then(d=>{if(live){setDetail(d);setHistory(d);setValues(d.draft);setCompanyId(d.workspaceId??"");}}).catch(e=>{if(live)setNotice(e.message);});return()=>{live=false;};},[api,featureId]);
  useEffect(()=>{if(!saved)return;let live=true;void api<Detail>(`/api/admin/official-features/${id}?page=${page}`).then(d=>{if(live)setHistory(d);}).catch(e=>{if(live)setNotice(e.message);});return()=>{live=false;};},[api,id,saved,page]);
  async function act(action:string,version?:number){setBusy(true);setNotice("");try{
    await api(`/api/admin/official-features/${id}`,{method:"POST",body:JSON.stringify({revision:detail?.revision??0,action,values,evidence,confirmed,version,...(action==="save"&&companyId&&!detail?.history.length?{workspaceId:companyId}:{})})});
    const next=await api<Detail>(`/api/admin/official-features/${id}`);setDetail(next);setHistory(next);setValues(next.draft);setSaved(true);setPage(1);setConfirmed(false);setEvidence("");onChanged();setNotice(action==="approve"?"新版本已认定；请在上架区选择是否发布或替换线上版本":"已保存");
  }catch(e){setNotice(e instanceof Error?e.message:"未能完成");}finally{setBusy(false);}}
  const changed=!!detail&&JSON.stringify(detail.draft)!==JSON.stringify(values);
  return <div className="sharing-form">
    <label>从 skill 文件导入<input type="file" accept=".md,.zip" disabled={busy|| (!!featureId&&!detail)} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file&&(!values.instructions||confirm('导入会替换编辑区的名称、用途和执行要求，继续？')))void uploadSkill(file);}}/></label>
    <p className="hint">支持 Markdown 或包含单个 SKILL.md 的 ZIP，最大 2MB。Markdown 参考资料与 ONE config.json 选项一起导入；带脚本或其他素材的包需要单独适配。</p>
    {imported?<details><summary>导入文件与检查事项</summary>{imported.warnings.map(w=><p key={w}>{w}</p>)}{imported.files.map(f=><p key={f}>{f}</p>)}</details>:null}
    <label>所属范围<select value={companyId} disabled={busy||!!detail?.history.length||!!detail?.workspaceId} onChange={e=>setCompanyId(e.target.value)}><option value="">行业通用功能</option>{companies.map(c=><option key={c.id} value={c.id}>{c.name}专属</option>)}</select></label>
    <label>功能标识<input value={id} disabled={saved||busy} placeholder="例如 industry-report" maxLength={64} onChange={e=>setId(e.target.value)}/></label>
    <label>功能分类<SearchPicker label="分类" value={values.category??'general'} options={featureCategories.map(c=>({value:c.id,label:c.name}))} onChange={category=>setValues({...values,category:category as OfficialFeatureValues['category']})}/></label>
    <label>使用倍率<input aria-label="功能使用倍率" type="number" min="0.001" max="100" step="0.1" disabled={busy} value={values.usageMultiplier??.6} onChange={e=>setValues({...values,usageMultiplier:Number(e.target.value)})}/></label><p className="hint">默认 0.6 倍。替换模型售价倍率，不再叠乘；保存、认定并上架后只对新任务生效。</p>
    {([['name','名称',60],['author','作者或合作方',100],['description','什么时候用',500],['instructions','具体怎么做',12000],['limitations','适用边界与限制',2000]] as const).map(([key,label,max])=><label key={key}>{label}{key==='name'||key==='author'?<input value={values[key]} maxLength={max} disabled={busy} onChange={e=>setValues({...values,[key]:e.target.value})}/>:<textarea rows={key==='instructions'?5:3} value={values[key]} maxLength={max} disabled={busy} onChange={e=>setValues({...values,[key]:e.target.value})}/>}</label>)}
    {values.skillAttribution!==undefined?<label>来源、许可与署名记录<textarea rows={5} maxLength={30000} disabled={busy} value={values.skillAttribution} onChange={e=>setValues({...values,skillAttribution:e.target.value})}/></label>:null}
    <DiscoveryMetadataEditor value={values.discovery} disabled={busy} onChange={discovery=>setValues({...values,discovery})}/>
    {values.experience?.mode==='image'?<p className="hint">图片功能请认定后上架给自己，在功能入口上传参考图并验证；后台文字试运行不调用图片模型。</p>:null}
    <FeatureBuilder api={api} values={values} onChange={next=>setValues(next.integration==='question_answer'&&next.tools?.some(t=>t.id==='oneHtml')?next:{...next,allowGuideModelChoice:undefined})} disabled={busy}/>
    {values.integration==='question_answer'&&values.tools?.some(t=>t.id==='oneHtml')?<label>
      <span><input type="checkbox" disabled={busy} checked={!!values.allowGuideModelChoice} onChange={e=>setValues({...values,allowGuideModelChoice:e.target.checked||undefined})}/> 允许 ONE 为分支指南网页选择模型</span>
      <small>仅对已开启此偏好的用户生效。模型须通过同题对照，其他任务沿用本功能模型。现有上架版本不变。</small>
    </label>:null}
    <button type="button" className="primary" disabled={busy|| (!!featureId&&!detail)} onClick={()=>void act("save")}>保存草稿</button>
    {saved&&detail?<FeatureTrial key={`${id}:${detail.revision}`} api={api} id={id} revision={detail.revision} usageMultiplier={values.usageMultiplier??.6} disabled={busy||changed||!values.modelId||values.experience?.mode==='image'||detail.status==='paused'}/>:null}
    {saved&&detail&&!detail.workspaceId?<FeatureRelease key={`release:${detail.revision}`} api={api} record={detail} disabled={busy||changed} onChanged={async()=>{const next=await api<Detail>(`/api/admin/official-features/${id}`);setDetail(next);setHistory(next);setValues(next.draft);onChanged();}}/>:null}
    {saved&&detail?<><details><summary>官方认定</summary><p>认定已保存的配置版本，不会自动上架。企业专属配置从企业管理入口交付；不要填写密钥或凭证。</p><label>验收记录<textarea rows={4} value={evidence} maxLength={4000} onChange={e=>setEvidence(e.target.value)} placeholder="测试范围、结果、局限及维护责任，至少 20 字"/></label><label className="sharing-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>确认只认定配置，不代表已开放运行</label><button type="button" disabled={busy||changed||!confirmed||evidence.trim().length<20} onClick={()=>void act("approve")}>认定保存的版本</button>{changed?<p>请先保存当前修改。</p>:null}</details>
      {detail.current?<button type="button" disabled={busy||detail.status==='paused'} onClick={()=>{if(confirm("停用当前认定版本？历史记录会保留。"))void act("pause");}}>停用当前版本</button>:null}
      <details><summary>版本记录 · {history?.total??0}</summary>{history?.history.map(v=><article key={v.version}><strong>v{v.version} · {v.values.name}</strong><p>{new Date(v.approvedAt).toLocaleString()}</p><details><summary>配置与验收</summary><p style={{whiteSpace:'pre-wrap'}}>{v.values.instructions}</p><p>{v.values.limitations}</p><p style={{whiteSpace:'pre-wrap'}}>{v.evidence}</p></details><button type="button" disabled={busy} onClick={()=>{if(confirm("恢复此版本到草稿？当前未保存的修改将被替换，不会自动重新启用。"))void act("restore",v.version);}}>恢复到草稿</button></article>)}<Pagination page={page} total={history?.total??0} size={5} onChange={setPage}/></details></>:null}
    {notice?<p role="status">{notice}</p>:null}
  </div>;
}
