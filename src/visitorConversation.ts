import type { AvatarArtifact } from './AvatarArtifacts';

export type VisitorRequest = <T>(path:string, options?:RequestInit) => Promise<T>;
export type VisitorRun = {
  id:string;
  operationId:string;
  content:string;
  status:string;
  response?:string;
  warning?:string;
  error?:string;
  artifacts?:AvatarArtifact[];
  finishReason?:string;
  stage?:string;
  createdAt:string;
  chargedMicros?:number;
};
export type VisitorPage = {items:VisitorRun[]; total:number; questionLimit?:number};
export const visitorAccept = '.pdf,.docx,.pptx,.xlsx,.xls,.csv,.txt,.md,.json,.png,.jpg,.jpeg,.webp,.gif';
type RemoteFile = {id:string; status:string; uploadedBytes:number; parseError?:string};
export type VisitorFile = {
  key:string;
  file:File;
  id?:string;
  state:'waiting'|'uploading'|'processing'|'ready'|'failed';
  reason?:string;
  action?:'replace'|'retry'|'check';
};
export function visitorFile(file:File):VisitorFile {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  const reason = file.size===0 ? '这是空文件，请先保存内容。'
    : !visitorAccept.split(',').includes(extension) ? '暂不支持这种格式，请换一个文件。'
    : file.size>200*1024**2 ? '超过 200 MB，请压缩或拆分。'
    : /\.(png|jpe?g|webp|gif)$/i.test(extension)&&file.size>20*1024**2 ? '图片超过 20 MB，请先压缩。'
    : undefined;
  const key = crypto.randomUUID();
  return reason ? {key,file,state:'failed',action:'replace',reason} : {key,file,state:'waiting'};
}

function fileStatus(row:VisitorFile, remote:RemoteFile):VisitorFile {
  if(!row.id || row.id!==remote.id) throw Error('文件信息不一致');
  const file = {key:row.key, file:row.file, id:row.id};
  if(remote.status==='ready') return {...file,state:'ready'};
  if(remote.status==='failed') return {...file,state:'failed',reason:remote.parseError||'没能读出文件内容，请检查格式。',action:'replace'};
  if(remote.status==='uploading') return {...file,state:'failed',reason:'文件还没传完。',action:'retry'};
  if(!['queued','parsing'].includes(remote.status)) throw Error('暂时无法核对这个文件');
  return {...file,state:'processing'};
}

async function readRemote(request:VisitorRequest, id:string) {
  const result = await request<{attachment:RemoteFile}>('/uploads/'+encodeURIComponent(id), {cache:'no-store'});
  if(result.attachment.id!==id) throw Error('文件信息不一致');
  return result.attachment;
}

// A missing read receipt isn't an upload failure. Rechecking must never create a second file.
export async function checkVisitorFile(row:VisitorFile, request:VisitorRequest):Promise<VisitorFile> {
  if(!row.id) return row;
  try { return fileStatus(row, await readRemote(request,row.id)); }
  catch { return {...row,state:'failed',action:'check',reason:'暂时没查到处理结果。'}; }
}

// The caller pins the request to one visitor session for the entire operation.
export async function transferVisitorFile(row:VisitorFile, request:VisitorRequest):Promise<VisitorFile> {
  if(row.state==='ready'||row.action==='replace') return row;
  if(row.action==='check'||row.state==='processing') return checkVisitorFile(row,request);
  const {file,key} = row;
  let id = row.id;
  try {
    let offset = 0;
    if(id) {
      const remote = await readRemote(request,id);
      if(remote.status!=='uploading') return fileStatus(row,remote);
      offset = remote.uploadedBytes;
      if(!Number.isSafeInteger(offset)||offset<0||offset>file.size) throw Error('无法核对上传进度');
    } else {
      const created = await request<{attachment:RemoteFile}>('/uploads', {
        method:'POST',body:JSON.stringify({name:file.name,size:file.size,mimeType:file.type}),
      });
      id = created.attachment.id;
      if(!id) throw Error('未收到上传凭证');
    }
    const path = '/uploads/'+encodeURIComponent(id);
    const chunk = 4 * 1024**2;
    for(;offset<file.size;offset+=chunk) {
      await request(path+'/chunks?offset='+offset,{
        method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:file.slice(offset,offset+chunk),
      });
    }
    await request(path+'/complete',{method:'POST'});
    return checkVisitorFile({key,file,id,state:'processing'},request);
  } catch (e) {
    const reason = e instanceof Error && 'status' in e ? e.message : '上传中断，请检查网络后重试。';
    return {file,id,key,state:'failed',action:'retry',reason};
  }
}

export function readyVisitorIds(files:VisitorFile[]) {
  if(files.some(f=>f.state!=='ready'||!f.id)) return undefined;
  return files.map(f=>f.id!);
}

// Fetch all pages with the existing guest credentials. Never export an incomplete
// transcript or turn attachment receipt IDs into public links.
export async function visitorTranscript(request:VisitorRequest, name:string, draft:string, files:VisitorFile[]) {
  const first = await request<VisitorPage>('/session?page=1',{cache:'no-store'});
  const runs = [...first.items];
  const changed = '记录刚有变化，请先查看最新进展，再保存完整对话。';
  for(let page=2; page<=Math.ceil(first.total/10);page++) {
    const result = await request<VisitorPage>('/session?page='+page,{cache:'no-store'});
    if(result.total!==first.total) throw Error(changed);
    runs.push(...result.items);
  }
  if(!runs.length||runs.length!==first.total||new Set(runs.map(r=>r.id)).size!==runs.length||runs.some(r=>r.status==='running')) throw Error(changed);
  const lines = [name+' · 对话记录', '共 '+runs.length+' 次提问。附件和成果文件需另行保存。'];
  runs.reverse().forEach((r,i)=>{
    lines.push('',(i+1)+' · 我',r.content,'',name,r.response||r.error||'（没有生成回答）');
    if(r.warning) lines.push(r.warning);
    if(r.artifacts?.length) lines.push('成果文件　'+r.artifacts.map(f=>f.name).join('、'));
  });
  if(draft.trim()) lines.push('','未发送的草稿',draft);
  if(files.length) lines.push('未发送的附件　'+files.map(f=>f.file.name).join('、'));
  return lines.join('\n');
}
