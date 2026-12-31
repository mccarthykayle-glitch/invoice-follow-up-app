// Loads the extension in a real browser and uses it, with a stand-in for the Claude API.
// node e2e.mjs [browser path] [screenshot folder]. Needs Playwright.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('playwright');
const ext = new URL('../extension', import.meta.url).pathname, [exe, shots] = process.argv.slice(2);
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ext-')), {
  executablePath: exe || undefined, headless: false, viewport: { width: 400, height: 900 }, ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--headless=new', '--no-sandbox', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`]
});
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 20000 }), id = new URL(sw.url()).host;
console.log(ctx.browser()?.version() || '', await sw.evaluate(() => navigator.userAgent));
assert.equal(await sw.evaluate(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick), true);
const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
const calls = []; let fail = 0;
await ctx.route('https://**', r => r.fulfill({ body: 'blocked in test' }));
await ctx.route('https://api.anthropic.com/**', async r => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
  const b = r.request().postDataJSON(); calls.push({ b, h: await r.request().allHeaders() });
  if (fail) return r.fulfill({ status: fail, headers: cors, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
  const reply = (content, stop_reason) => r.fulfill({ headers: cors, json: { id: 'msg_' + calls.length, type: 'message', role: 'assistant', model: b.model, content, stop_reason, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 500 } } });
  const use = (n, name, input) => ({ type: 'tool_use', id: `toolu_${calls.length}${n}`, name, input }), text = 'Hi Marcus,\n\nInvoice INV-1044 for $640 is a few days late. Could you pay it this week?\n\nThank you,\nHarbor Plumbing';
  if (b.messages.length === 1) return reply([use(1, 'suggest_wait', { number: 'INV-1041', reason: 'They asked for email.' }), use(2, 'queue_draft', { number: 'INV-1044', subject: 'Invoice INV-1044', body: text.replace('$640', '$64') }), use(3, 'queue_draft', { number: 'Q-207', subject: 'Your quote Q-207', body: 'Hi Priya,\n\nAny questions about quote Q-207 for $7,200?\n\nThank you,\nHarbor Plumbing' })], 'tool_use');
  if (b.messages.length === 3) return reply([use(1, 'queue_draft', { number: 'INV-1044', subject: 'Invoice INV-1044 <b>x</b>', body: text })], 'tool_use');
  return reply([{ type: 'text', text: 'Done.' }], 'end_turn');
});
await p.goto(`chrome-extension://${id}/panel.html`); await p.waitForSelector('article');
const card = n => p.locator(`#cards article[data-number="${n}"]`), shot = n => shots && p.screenshot({ path: join(shots, n + '.png'), fullPage: true });
const weekend = await p.evaluate(() => [0, 6].includes(new Date().getDay()));
await shot('1-queue');
assert.equal(await p.locator('#cards article').count(), 3);
await p.click('#run'); assert.ok(await p.isVisible('#k-key')); // no key yet
await p.fill('#k-key', 'nope'); await p.click('#kf .go'); assert.match(await p.textContent('#ke'), /sk-ant-/);
await p.fill('#k-key', 'sk-ant-test-000000000000000000000'); await shot('2-settings'); await p.click('#kf .go'); await p.waitForSelector('#msg:has-text("until you close")');
assert.equal(await p.evaluate(async () => (await chrome.storage.local.get('key')).key), undefined);
await p.click('[data-tab=queue]'); await p.fill('#wishes', 'Be friendly'); await p.click('#run'); await p.waitForSelector('#step:has-text("2 written")');
console.log(await p.textContent('#step')); await shot('3-claude');
assert.match(await p.textContent('#step'), /2 written, 1 to hold back\. Cost about \$0\.04/);
assert.equal(calls.length, 3); const [c] = calls;
assert.equal(c.b.model, 'claude-opus-5-6'); assert.equal(c.b.thread, undefined); assert.equal(c.b.fallbacks, 'default'); assert.match(c.h['anthropic-beta'], /server-side-fallback-2026-07-01/);
assert.ok(!/@/.test(JSON.stringify(c.b.messages)), 'no email address goes to Claude'); assert.match(JSON.stringify(c.b.messages), /Be friendly/);
const back = calls[1].b.messages.at(-1).content; assert.equal(back.filter(k => k.is_error).length, 1); assert.match(JSON.stringify(back), /amount exactly as \$640/);
assert.match(await card('INV-1044').textContent(), /<b>x<\/b>/); assert.match(await card('Q-207').textContent(), /no thanks/); assert.match(await card('INV-1041').textContent(), /suggests waiting/);
await card('INV-1041').getByText('Remind them anyway').click(); assert.match(await card('INV-1041').textContent(), /Standard wording/);
await card('INV-1041').getByText('Edit email').click(); await card('INV-1041').locator('input').fill('My own words'); await card('INV-1041').getByText('Save email').click(); assert.match(await card('INV-1041').textContent(), /My own words.*/s);
if (!weekend) {
  assert.match(await card('INV-1044').locator('a').getAttribute('href'), /^https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1&to=marcus%40/);
  await card('INV-1044').getByText('I sent it').click(); assert.equal(await card('INV-1044').count(), 0);
}
await p.reload(); await p.waitForSelector('article'); assert.match(await card('INV-1041').textContent(), /My own words/);
fail = 401; await p.click('#run'); await p.waitForSelector('#step:has-text("did not accept that key")'); fail = 0;
await p.click('[data-tab=items]'); await shot('4-invoices');
await p.click('[data-tab=queue]'); await p.click('#begin'); await p.fill('#b-name', 'Acme'); await p.selectOption('#b-cur', 'R'); await p.selectOption('#b-mail', 'outlook'); await p.click('#bf .go');
await p.click('[data-tab=items]'); await p.click('#add'); await p.click('#ef .go'); assert.match(await p.textContent('#ee'), /Add a number/);
const due = await p.evaluate(() => { const d = new Date(Date.now() - 4 * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
for (const [k, v] of Object.entries({ number: 'A-1', company: '<img src=x onerror=alert(1)>', contact: 'Zed Q', email: 'z@x.example', job: 'paint', amount: 'R1 250,50', date: due })) await p.fill('#f-' + k, v);
await shot('5-add'); await p.click('#ef .go'); await p.click('[data-tab=queue]');
assert.match(await card('A-1').textContent(), /R1,250\.50/); assert.equal(await p.locator('img').count(), 0);
if (!weekend) { assert.match(await card('A-1').locator('a').getAttribute('href'), /^https:\/\/outlook\.office\.com\//); await p.waitForTimeout(500); assert.equal(await sw.evaluate(() => chrome.action.getBadgeText({})), '1'); }
await p.setViewportSize({ width: 320, height: 800 }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
await p.click('[data-tab=settings]'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#save')]); assert.match(dl.suggestedFilename(), /invoice-backup/);
await p.click('#wipe'); await p.click('#wipe'); await p.waitForSelector('#msg:has-text("erased")'); assert.equal(await p.evaluate(async () => (await chrome.storage.session.get('key')).key), undefined);
const real = errors.filter(e => !/401/.test(e)); assert.deepEqual(real, []);
console.log('Browser checks passed'); await ctx.close();
