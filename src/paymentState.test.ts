import test from 'node:test';
import assert from 'node:assert/strict';
import {isTopUpQuote,orderLabel,orderState,quoteTopUp,usableReceipt,type Order} from './paymentState';

test('top-up checkout uses integer fen and requires a matching personal order receipt',()=>{
  for(const invalid of ['', '0','-1','0.001','1e2','1,000','3.500','10000.01'])assert.equal(quoteTopUp(invalid),undefined);
  assert.equal(quoteTopUp('0.01')!.micros,1428);
  assert.equal(quoteTopUp('10000.00')!.micros,1428571428);
  const quote=quoteTopUp(' 10.50 ')!;
  assert.deepEqual(quote,{fen:1050,micros:1500000});
  const order:Order={id:'mine',status:'pending',amountCny:10.5,requestedMicros:1.5e6,permanentTopUp:true,cnyPerPowerSnapshot:7,createdAt:''};
  assert.ok(isTopUpQuote(order,quote));assert.equal(orderLabel(order),'充值 1.5 永久电力');
  for(const patch of [{amountCny:11},{requestedMicros:1.4e6},{cnyPerPowerSnapshot:6},{permanentTopUp:false},{product:{kind:'membership',id:'m',label:'会员'}}]){
    assert.ok(!isTopUpQuote({...order,...patch},quote));
  }
});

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
