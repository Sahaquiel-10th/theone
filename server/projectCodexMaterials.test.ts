import test from 'node:test';
import assert from 'node:assert/strict';
import type {Database} from './types.js';
import {prepareProjectCodexMaterials} from './projectCodexMaterials.js';

const scope={workspaceId:'w',userId:'u',conversationId:'c'};
const answer={...scope,id:'a',createdAt:'2026-12-01',role:'assistant',content:'仅这条回复'};
const fixture=()=>({
  users:[{id:'u',enabled:true}],workspaces:[{id:'w',status:'active'}],workspaceMembers:[{...scope}],
  conversations:[{...scope,id:'c',folderId:'p',projectChat:true,messages:[answer]}],messages:[answer],
  attachments:['text','document','spreadsheet','presentation','image'].map((kind,index)=>({
    ...scope,kind,id:String(index),originalName:'demo'+index,createdAt:'2026-12-01',status:'ready',
    storagePath:'/synthetic/never_expose',extractedText:'DATA'+index,
  })),
}) as unknown as Database;

test('only selected project reply and readable document text are relayed, never file paths or other uploads',async()=>{
  const db=fixture();
  const handoff=await prepareProjectCodexMaterials(db,scope,{attachmentIds:['0','2','3'],referenceMessageId:'a'},'/synthetic');
  assert.match(handoff.context,/仅这条回复/);
  for(const n of [0,2,3])assert.ok(handoff.context.includes('DATA'+n));
  assert.doesNotMatch(handoff.context,/DATA1|DATA4|never_expose/);
  db.workspaceMembers[0].status='disabled';
  assert.throws(()=>handoff.assertCurrent(db));
});
test('incomplete, oversize, image, foreign or stale material cannot be substituted',async()=>{
  for(const patch of [{workspaceId:'w2'},{userId:'other'},{conversationId:'c2'},{textChars:1},{kind:'image'},{extractedText:'x'.repeat(60001)},{status:'processing'}]){
    const db=fixture();
    Object.assign(db.attachments[0],patch);
    await assert.rejects(prepareProjectCodexMaterials(db,scope,{attachmentIds:['0']},'/synthetic'));
  }
  const db=fixture();
  const {assertCurrent}=await prepareProjectCodexMaterials(db,scope,{referenceMessageId:'a'},'/synthetic');
  db.messages[0]={...db.messages[0],content:'替换'};
  assert.throws(()=>assertCurrent(db));
});
