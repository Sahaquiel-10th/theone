import test from 'node:test';
import assert from 'node:assert/strict';
import {orderState,usableReceipt,type Order} from './paymentState';

test('expiry hides the original code on time, never blocks a late confirmed payment',()=>{
  const expires=Date.now()+10000,order:Order={id:'mine',amountCny:9,status:'pending',createdAt:new Date().toISOString(),checkout:'ready',expiresAt:new Date(expires).toISOString()};
  const qrCode='data:image/png;base64,fixture';
  assert.equal(usableReceipt({order,qrCode},order.id).qrCode,qrCode);
  assert.throws(()=>usableReceipt({order,qrCode},'other'));
  assert.equal(orderState(order,expires-1),'ready');
  assert.equal(orderState(order,expires),'expired');
  assert.equal(orderState({...order,status:'paid'},expires),'paid');
  for(const props of [{checkout:'expired' as const},{checkout:'unconfirmed' as const},{expiresAt:undefined},{expiresAt:'invalid'},{status:'paid'},{status:'cancelled'}]){
    assert.equal(usableReceipt({order:{...order,...props},qrCode},order.id).qrCode,null);
  }
});
