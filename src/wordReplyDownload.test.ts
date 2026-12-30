import test from 'node:test';
import assert from 'node:assert/strict';
import {wordDownloadName,WordReplyDownload} from './WordReplyDownload';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

test('reply download uses the server title with a safe .docx fallback',()=>{
 const header=(name:string)=>"attachment; filename*=UTF-8''"+encodeURIComponent(name);
 assert.equal(wordDownloadName(header('采购清单.docx')),'采购清单.docx');
 for(const value of [header('../a.docx'),header('test.docx.exe'),header('fake\u202e.docx'),null,"filename*=UTF-8''%ff.docx"])
   assert.equal(wordDownloadName(value),'ONE 回复.docx');
 const html=renderToStaticMarkup(createElement(WordReplyDownload,{taskId:'own',messageId:'source'}));
 assert.match(html,/导出 Word/);assert.match(html,/不消耗电力/);assert.doesNotMatch(html,/href=/);
});
