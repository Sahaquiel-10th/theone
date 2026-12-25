import {fork} from 'node:child_process';
import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import {extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Attachment} from './types.js';

export type SheetPlan = {mode:'clean'|'filter'; terms:string[]; deduplicate:boolean};
export class SpreadsheetProcessingError extends Error {}
type File = Pick<Attachment,'originalName'|'storagePath'|'size'>;
type Result = {bytes:Buffer;summary:string;filename:string};

const errors = {
  read:'读取原表时发现文件不可用或大小已变化，请重新上传原件。',
  type:'读取原表时无法识别格式，请另存为 XLSX、XLS 或 UTF-8 CSV 后上传。',
  parse:'未能完整解析工作表，请检查文件能否打开，另存为不加密的 XLSX 或 UTF-8 CSV 后上传。',
  large:'读取表格时超出处理上限，请拆分工作表或移除无关图片后再上传。没有只处理前几行。',
  empty:'读到了表格，但没找到表头以外的有效数据行。请检查工作表，补充数据后再上传。',
  formula:'读取表格时发现没有可用结果的公式，请在 Excel 中重新计算并保存，或粘贴为值后再上传。',
  filter:'筛选条件还不明确，请告诉我要查找的关键词。',
  write:'整理后的表格无法完整导出，请拆分工作表或缩短超长单元格后重试。',
  verify:'生成的表格没有通过逐行核对，未交付文件。请另存为标准 XLSX 后重试。',
  limit:'处理工作表时超时或资源不足，请拆成较小的表格后重试。原件已保留。',
};
const failure=(key:keyof typeof errors)=>new SpreadsheetProcessingError(errors[key]);
const maxBytes = 12 * 1024 * 1024;

// The caller has already resolved this exact owned attachment. Neither the
// source path nor the display name, service environment or secrets go to IPC.
async function readOriginal(file:File) {
  if(file.size>maxBytes)throw failure('large');
  try {
    const handle=await fs.open(file.storagePath,constants.O_NOFOLLOW|constants.O_RDONLY|constants.O_NONBLOCK);
    try {
      const stat=await handle.stat();
      if(!stat.isFile()||stat.nlink!==1||stat.size!==file.size||!file.size)throw failure('read');
      const bytes=Buffer.alloc(file.size);
      let offset=0;
      while(offset<bytes.length){
        const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
        if(!bytesRead)throw failure('read');
        offset+=bytesRead;
      }
      const end=await handle.stat();
      if(end.size!==file.size||end.mtimeMs!==stat.mtimeMs||end.ctimeMs!==stat.ctimeMs)throw failure('read');
      return bytes;
    }finally{await handle.close();}
  }catch{throw failure('read');}
}

async function run(file:File,plan:SheetPlan):Promise<Result>{
  const extension=extname(file.originalName).toLowerCase();
  if(!['.xlsx','.xls','.csv'].includes(extension))throw failure('type');
  const bytes=await readOriginal(file);
  const modules=await fs.realpath(fileURLToPath(new URL('../node_modules',import.meta.url)));
  const [major,minor]=process.versions.node.split('.').map(Number);
  const permission=major>22||major===22&&minor>=13?'--permission':'--experimental-permission';
  return new Promise((resolve,reject)=>{
    const worker=fork(fileURLToPath(new URL('./spreadsheetProcessingWorker.cjs',import.meta.url)),[],{
      serialization:'advanced',stdio:['ignore','ignore','ignore','ipc'],env:{NODE_ENV:'production'},
      execArgv:[permission,'--allow-fs-read='+modules,'--max-old-space-size=256','--disallow-code-generation-from-strings'],
    });
    const timer=setTimeout(()=>worker.kill('SIGKILL'),45_000);
    let response:{error?:keyof typeof errors;bytes?:Buffer;summary?:string}|undefined;
    worker.once('message',message=>{response=message as typeof response;});
    worker.once('error',()=>{clearTimeout(timer);worker.kill('SIGKILL');reject(failure('limit'));});
    worker.once('exit',code=>{
      clearTimeout(timer);
      if(code!==0||!response)return reject(failure('limit'));
      if(response.error&&Object.hasOwn(errors,response.error))return reject(failure(response.error));
      const {bytes,summary}=response;
      if(!Buffer.isBuffer(bytes)||!bytes.length||typeof summary!=='string'||!summary)return reject(failure('verify'));
      resolve({bytes,summary,filename:plan.mode==='filter'?'筛选结果与整理全表.xlsx':'整理全表.xlsx'});
    });
    worker.send({bytes,extension,plan},err=>{if(err)worker.kill('SIGKILL');});
  });
}

// The ONE service has a shared memory cap. Serialize only these short-lived
// workers across workspaces, never retaining another user's result or bytes.
let available=Promise.resolve();
export function processSpreadsheet(file:File,plan:SheetPlan,verify?:()=>Promise<void>):Promise<Result>{
  const work=available.then(async()=>{
    // Queue time may outlive the original permission. Preserve admission
    // errors instead of turning a revocation into a file-size suggestion.
    await verify?.();
    return run(file,plan).catch(error=>{
      throw error instanceof SpreadsheetProcessingError?error:failure('limit');
    });
  });
  available=work.then(()=>{},()=>{});
  return work;
}
