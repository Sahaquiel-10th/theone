import {discoveryLines, type DiscoveryMetadata} from '../server/discoveryMetadata';
import {useEffect,useId,useState} from 'react';

const parseTags=(text:string)=>text.split(/[,，、;；\n]/).map(item=>item.trim()).filter(Boolean);
function TagsInput({value=[],onChange,disabled,placeholder}:{value?:string[];onChange:(items:string[])=>void;disabled:boolean;placeholder:string}) {
  const [text,setText]=useState(value.join('，'));
  useEffect(()=>{if(JSON.stringify(parseTags(text))!==JSON.stringify(value))setText(value.join('，'));},[value]);
  return <input disabled={disabled} value={text} maxLength={730} placeholder={placeholder} onChange={event=>{setText(event.target.value);onChange(parseTags(event.target.value));}}/>;
}

const parseLines=(text:string)=>text.split(/\r?\n/).map(item=>item.trim()).filter(Boolean);
function ResultHints({field,value=[],onChange,disabled}:{
  field:keyof typeof discoveryLines;value?:string[];onChange:(items:string[])=>void;disabled:boolean
}) {
  const {label,count,length}=discoveryLines[field];
  const [text,setText]=useState(value.join('\n'));
  const hintId=useId();
  useEffect(()=>{
    // Keep newlines and unfinished input while typing. Replace it on a record change.
    setText(previous=>JSON.stringify(parseLines(previous))===JSON.stringify(value)?previous:value.join('\n'));
  },[value]);
  const items=parseLines(text),long=items.findIndex(item=>item.length>length);
  const error=items.length>count?`已填 ${items.length} 条，请精简到 ${count} 条以内`
    :long>=0?`第 ${long+1} 条超过 ${length} 字，请缩短`:'';
  return <label>{label}（可选）
    <textarea disabled={disabled} rows={2} aria-label={label} aria-describedby={hintId} aria-invalid={!!error}
      value={text} onChange={event=>{const next=event.target.value;setText(next);onChange(parseLines(next));}}
      placeholder={field==='examples'?'例如，门店巡检报告，按风险列出问题和处理建议':'例如，每个问题都标明实际值、目标值和复查时间'}/>
    <small id={hintId} className={error?'error':'hint'} aria-live="polite">{error||`每行一条，最多 ${count} 条，每条 ${length} 字以内`}</small>
  </label>;
}

export function DiscoveryMetadataEditor({value,onChange,disabled=false}:{value?:DiscoveryMetadata;onChange:(value:DiscoveryMetadata)=>void;disabled?:boolean}) {
  return <details><summary>调度如何找到这个能力</summary>
    <div className="sharing-form">
      <p className="hint">让 ONE 在用户只说目标时也能找到合适的能力。这些说明发布后生效，不会增加权限。</p>
      {([['industries','适用行业','例如宠物、餐饮，通用能力可留空'],['scenarios','适用场景','例如开业促销、会议准备、客户跟进'],['aliases','常用叫法','例如攻略、导览、使用手册']] as const).map(([key,label,placeholder])=><label key={key}>{label}<TagsInput disabled={disabled} value={value?.[key]} placeholder={placeholder} onChange={items=>onChange({...value,[key]:items})}/></label>)}
      <label>什么情况不适用<textarea disabled={disabled} rows={2} maxLength={500} value={value?.avoidWhen??''} placeholder="例如，一句话就能回答的问题" onChange={event=>onChange({...value,avoidWhen:event.target.value})}/></label>
      <p className="hint">只写可公开的示例和检查要点。请勿填写客户资料、密钥或内部提示词。</p>
      {(['examples','acceptance'] as const).map(field=><ResultHints key={field} field={field} value={value?.[field]} disabled={disabled} onChange={items=>onChange({...value,[field]:items})}/>)}
    </div>
  </details>;
}
