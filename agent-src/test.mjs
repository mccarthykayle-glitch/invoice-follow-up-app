// Checks the rules, the queue and the limits on what Claude may write. Run with "npm test".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../extension/core.js';

const thu = '2026-12-31', sat = '2027-01-02';
const make = (items, biz = {}) => C.clean({ biz: { name: 'Acme Repairs', address: '1 Road', cur: 'R', ...biz }, items });
const inv = (number, due, more = {}) => ({ type: 'Invoice', number, company: 'Co ' + number, contact: 'Ann Lee', email: number.toLowerCase() + '@x.example', job: 'repairs', amount: 1250.5, due, payer: 'Average', ...more });

// The rules match the web app's, line for line, apart from the currency.
const body = s => s.slice(s.indexOf('var PLANS'), s.indexOf("  return '';\n}", s.indexOf('function nextText'))).replace(/let currency.*\n/, '').replace(/function money.*\n/, '');
assert.equal(body(readFileSync(new URL('../extension/core.js', import.meta.url), 'utf8')), body(readFileSync(new URL('../index.html', import.meta.url), 'utf8')));

let d = make([inv('INV-1', '2026-12-20'), inv('INV-2', '2026-12-28'), inv('INV-3', '2027-01-20'), inv('INV-4', '2026-12-01', { status: 'Paid' })]);
let q = C.buildQueue(d, {}, thu);
assert.deepEqual(q.list.map(x => x.item.number), ['INV-1', 'INV-2']);
assert.match(q.list[0].body, /R1,250\.50/);
q = C.buildQueue(d, {}, sat); assert.equal(q.now, false); assert.equal(q.day, '2027-01-04');

// One email per customer per day, also after one was sent.
d = make([inv('INV-1', '2026-12-20', { email: 'a@x.example' }), inv('INV-2', '2026-12-20', { email: 'A@x.example' })]);
assert.equal(C.buildQueue(d, {}, thu).list.length, 1);
d.items[0].log.push({ step: 1, date: thu }); assert.equal(C.buildQueue(d, {}, thu).list.length, 0);

// A stored draft is used, and dropped once the invoice or the day changes.
d = make([inv('INV-1', '2026-12-20')]); let x = C.buildQueue(d, {}, thu).list[0];
const drafts = { 'INV-1': { stamp: x.stamp, subject: 'Mine', body: 'Mine', by: 'you', wait: '' } };
assert.equal(C.buildQueue(d, drafts, thu).list[0].subject, 'Mine');
d.items[0].amount = 9; assert.equal(C.buildQueue(d, drafts, thu).list[0].by, 'rules'); d.items[0].amount = 1250.5;
assert.equal(C.buildQueue(d, drafts, '2027-01-01').list[0].by, 'rules');

// Quotes need an address and keep their opt-out line.
const quote = { type: 'Quote', number: 'Q-1', contact: 'Bo', email: 'b@x.example', job: 'refit', amount: 10, sent: '2026-12-22' };
assert.equal(C.buildQueue(make([quote], { address: '' }), {}, thu).list.length, 0);
assert.match(C.splitFooter(C.buildQueue(make([quote]), {}, thu).list[0].body)[1], /no thanks/);

// What Claude writes is checked.
d = make([inv('INV-1', '2026-12-20', { link: 'https://pay.example/1' }), inv('INV-9', '2026-12-20')]); x = C.buildQueue(d, {}, thu).list[0];
const good = 'Hi Ann,\n\nInvoice INV-1 for R1,250.50 is unpaid. Pay here: https://pay.example/1\n\nThanks,\nAcme Repairs', bad = (b, s = 'Invoice INV-1') => C.checkDraft(s, b, x, d);
assert.equal(bad(good), '');
for (const b of [good.replace('R1,250.50', 'R125.50'), good.replace('Acme Repairs', 'Bob'), good.replace('pay.example', 'evil.example'), good + ' https://evil.example', good + ' see evil.com', good + ' x@evil.example', good + ' INV-9', 'short', good + 'x'.repeat(2000)]) assert.notEqual(bad(b), '', b.slice(0, 200));
assert.notEqual(bad(good, 'a\nBcc: x'), '');

// Damaged or hostile input is made safe.
assert.throws(() => C.clean(null)); assert.equal(C.clean({ items: [{ status: 'x', due: 'x', log: [{ step: 99 }] }, null, 4] }).items.length, 1);
assert.ok(C.mailLink('gmail', 'a&b@x.co', 'x&bcc=y', 'z').includes('su=x%26bcc%3Dy'));
console.log('All checks passed');
