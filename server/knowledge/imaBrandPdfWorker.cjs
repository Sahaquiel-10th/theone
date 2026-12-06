// The parent supplies bytes over stdin. The worker has no URL, credentials,
// writable directory or inherited application environment.
const ignored = new Set('怎么 如何 怎样 什么 这个 一个 可以 我们 你们 他们 分享 帮我 关于 一篇 一条 围绕 相关'.split(' '));

function searchTerms(query) {
  const terms = new Set();
  const segments = new Intl.Segmenter('zh', { granularity: 'word' });
  for (const token of query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) {
    if (token.length > 1 && !ignored.has(token)) terms.add(token);
    for (const { segment } of segments.segment(token)) {
      if (segment.length > 1 && !ignored.has(segment)) terms.add(segment);
    }
  }
  return [...terms];
}

async function readInput(declared, maximum) {
  const buffer = declared ? Buffer.allocUnsafe(declared) : null;
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    if (size + chunk.length > (declared || maximum)) throw Error('size');
    if (buffer) chunk.copy(buffer, size);
    else chunks.push(chunk);
    size += chunk.length;
  }
  if (!size || (declared && declared !== size)) throw Error('size');
  return buffer || Buffer.concat(chunks, size);
}

async function findPassages(buffer, query) {
  if (buffer.subarray(0, 5).toString() !== '%PDF-') throw Error('signature');
  globalThis.self = globalThis;
  const pdf = require('pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js');
  const doc = await pdf.getDocument({ data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length), isEvalSupported: false });
  const terms = searchTerms(query);
  const passages = [];
  let totalText = 0;
  if (doc.numPages > 1200) throw Error('pages');
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const { items } = await page.getTextContent();
    // The workbook is printed as a spreadsheet. Keep distinct rows separate.
    const rows = new Map();
    for (const item of items) {
      if (!item.str) continue;
      totalText += item.str.length;
      if (totalText > 3_000_000) throw Error('text bounds');
      const y = Math.round(item.transform[5]);
      const row = rows.get(y) || { end: null, cells: [''] };
      const x = item.transform[4];
      // Narrow spreadsheet columns clip an overflowing cell. PDF.js exposes
      // the overlap in glyph coordinates even when the textual runs touch.
      if (row.end !== null && (x < row.end - 2 || x > row.end + 9)) row.cells.push('');
      row.cells[row.cells.length - 1] += item.str;
      row.end = x + item.width;
      rows.set(y, row);
    }
    page.cleanup();
    for (const cell of [...rows.values()].flatMap(row => row.cells)) {
      const text = cell.replace(/\s+/g, ' ').trim();
      if (text.length < 8) continue;
      const lower = text.toLowerCase();
      const matched = terms.filter(term => lower.includes(term));
      if (!matched.length) continue;
      const score = matched.reduce((n, t) => n + Math.min(16, t.length) ** 2, 0);
      const start = Math.max(0, lower.indexOf(matched[0]) - 220);
      passages.push({ number, score, text: text.slice(start, start + 850) });
    }
  }
  if (!totalText) throw Error('no readable text');
  passages.sort((a, b) => b.score - a.score || b.text.length - a.text.length || a.number - b.number);
  const unique = new Map();
  for (const hit of passages) {
    if (!unique.has(hit.text)) unique.set(hit.text, '第 ' + hit.number + ' 页｜' + hit.text);
    if (unique.size >= 6) break;
  }
  return [...unique.values()].join('\n\n');
}

process.once('message', async ({ query, declared, maximum }) => {
  try {
    if (typeof query !== 'string' || query.length > 400 || !Number.isSafeInteger(declared) || declared < 0
      || maximum !== 128 * 1024 * 1024 || declared > maximum) throw Error('input');
    const buffer = await readInput(declared, maximum);
    process.send({ text: await findPassages(buffer, query) });
  } catch {
    process.send({ unavailable: true });
  }
  process.disconnect();
});
