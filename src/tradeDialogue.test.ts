import test from 'node:test';
import assert from 'node:assert/strict';
import { extractInquiry, salesReply, type SalesProduct } from './tradeDialogue';

const item: SalesProduct = {
  name: '取暖器', en: 'Heater', de: 'Heizgerät', model: 'H-2000',
  spec: '2,000 W · 230 V', moq: 300, leadDays: 28,
};

test('sales preview answers product, branding, timing, quote and sample questions', () => {
  assert.match(salesReply('What are the specifications?', 'en', item), /Heater.*H-2000.*2,000 W/);
  assert.match(salesReply('Can I order 500 units with our logo?', 'en', item), /300 units.*logo.*port/);
  assert.match(salesReply('What is the lead time?', 'en', item), /roughly 28 days.*confirmation/);
  assert.match(salesReply('Could you quote for 800 units to Hamburg?', 'en', item), /confirm the price.*Hamburg/);
  assert.match(salesReply('Do you have samples?', 'en', item), /samples.*confirmation/);
  assert.match(salesReply('CE certification?', 'en', item), /must be checked/);
});

test('German and Chinese responses use the selected language and flag orders below MOQ', () => {
  assert.match(salesReply('Was kosten 200 Stück nach München mit eigenem Logo?', 'de', item), /300 Stück.*geprüft.*Logo.*Preis.*München/);
  assert.match(salesReply('贴牌500台运到德国汉堡多少钱，多久交货，有认证吗？', 'zh', item), /定制.*报价.*28 天.*核对证书.*德国汉堡。/);
  assert.match(salesReply('Do you have samples?', 'zh', item), /样品/);
  assert.match(salesReply('Hi', 'de', item), /Heizgerät.*Stückzahl/);
});

test('buyer details update over several turns and are not shared across conversations', () => {
  assert.deepEqual(extractInquiry([
    'Can I order 500 units with our logo?', 'Please quote to Hamburg.',
    'Actually 1,200 pcs to New York and 2 pcs samples. buyer@example.com',
    'What is the price?',
  ]), {quantity: 1200, destination: 'New York', email: 'buyer@example.com', needs: ['贴牌定制', '报价', '样品']});
  assert.deepEqual(extractInquiry([]), {needs: []});
  assert.deepEqual(extractInquiry(['I would like to request a quote.']), {needs: ['报价']});
  assert.equal(extractInquiry(['Please ship 100 units to the US.']).destination, 'US');
  assert.deepEqual(extractInquiry(['H-2000 2,000 W · 230 V. 28 days. H-100 units.']), {needs: []});
  assert.deepEqual(extractInquiry(['请订８００台，另要２台样品。送到英国要多久？']), {quantity: 800, destination: '英国', needs: ['样品', '交期与物流']});
  assert.equal(extractInquiry(['Ich möchte 2.000 Stück nach Hamburg bestellen.']).quantity, 2000);
  assert.equal(extractInquiry(['Ich möchte 2.000 Stück nach Hamburg bestellen.']).destination, 'Hamburg');
});
