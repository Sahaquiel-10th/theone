import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {AdminAccount,type AccountSummary} from "./AdminAccount";
import {PowerConfirmation} from "./AdminPowerControls";
import {accountScope} from "./oneNumber";

const user={id:'a',defaultWorkspaceId:'wa',enabled:true,username:'one_a',role:'user',oneNumber:'987654321',profile:{displayName:'小栗'}};
const summary:AccountSummary={userId:'a',workspaceId:'wa',wallet:{kind:'personal',availableMicros:17e6,heldMicros:3e6,balanceMicros:0,
  current:{tier:'standard',endsAt:'2030-01-01T00:00:00.000Z',grantedMicros:40e6,remainingMicros:20e6},next:null,expired:false},
  today:{chargedMicros:0},sevenDays:{chargedMicros:3e6},total:{chargedMicros:24e6}};
const render=(stats:AccountSummary,tab:'usage'|'gift'|'ledger')=>renderToStaticMarkup(createElement(AdminAccount,{
  user,actorId:'admin',summary:stats,api:async()=>{throw Error('no network');},reload:async()=>{},open:{scope:accountScope(user),tab},onOpen:()=>{},activityLabel:()=>'辅助',children:null,
}));
test('one account shows exact usable funds and allows direct gifting without a second user picker',()=>{
 const html=render(summary,'gift');
 for(const label of ['小栗','ONE 987 654 321','可用 17','其中预占','普通会员','用量明细','电力流水','赠送永久电力','设备与账号'])assert.ok(html.includes(label));
 assert.doesNotMatch(html,/额度操作用户/);
 const receipt=renderToStaticMarkup(createElement(PowerConfirmation,{username:'小栗',receipt:{entryId:'ledger-1',kind:'gift',amountMicros:10e6,beforeMicros:0,afterMicros:10e6,availableBeforeMicros:17e6,availableAfterMicros:27e6,remark:'补齐电力'}}));
 assert.match(receipt,/17 → 27/);assert.match(receipt,/ledger-1/);assert.match(receipt,/补齐电力/);
});
test('another user, an old workspace or company billing cannot populate personal wallet actions',()=>{
 for(const stat of [{...summary,userId:'b'},{...summary,workspaceId:'wb'},{...summary,wallet:{kind:'company' as const}}]){
   const html=render(stat,'gift');
   assert.doesNotMatch(html,/可用 17|赠送电力|电力流水|确认赠送/);
 }
});
