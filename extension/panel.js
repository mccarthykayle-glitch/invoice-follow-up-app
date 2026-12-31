// Copyright (c) 2026 Kayle McCarthy. All rights reserved. See LICENSE.md.
import * as C from './core.js';
import { MODELS, MOST, request, runClaude, explain } from './claude.js';

const $ = id => document.getElementById(id), local = chrome.storage.local, session = chrome.storage.session;
let data = C.blank(), drafts = {}, set = { mail: 'gmail', model: 'claude-opus-5-6' }, key = '', editing = null, writing = null, running = null;

/** Builds an element. All text goes in as text, never as HTML, because customers' details are untrusted. */
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return n; };
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
const nice = s => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const tidy = t => t.replace(/\d{4}-\d\d-\d\d/, nice);
let hush; const say = t => { clearTimeout(hush); $('msg').textContent = t; hush = setTimeout(() => $('msg').textContent = '', 7000); };

async function read() {
  const s = await local.get(['data', 'drafts', 'set', 'key']);
  try { data = s.data ? C.clean(s.data) : C.examples(); } catch { data = C.blank(); say('Your saved information could not be read. Restore a backup in Settings.'); }
  drafts = s.drafts || {}; set = { ...set, ...s.set }; if (!MODELS[set.model]) set.model = 'claude-opus-5-6';
  key = s.key || (await session.get('key')).key || '';
}
const put = async o => { try { await local.set(o); } catch { say('This browser is not saving your work. Download a backup before you close this.'); } };
const change = async (f, text) => { f(); data = C.clean(data); await put({ data, drafts }); draw(); if (text) say(text); };

/* ---------- Queue ---------- */

function draw() {
  const q = C.buildQueue(data, drafts), ready = q.list.filter(x => !x.wait), n = ready.length;
  $('sub').textContent = data.biz.name || 'Add your business name in Settings';
  $('sample').hidden = !data.sample;
  $('count').textContent = n ? `${n} reminder${n > 1 ? 's' : ''} ready ${q.now ? 'today' : 'for Monday'}` : q.list.length ? 'Everything due is waiting' : q.now ? 'No reminders due today' : 'Nothing to send this weekend';
  $('agent').hidden = !q.list.length;
  $('run').disabled = !!running; $('stop').hidden = !running; $('run').textContent = running ? 'Claude is writing...' : 'Write with Claude';
  $('how').textContent = key ? 'Claude rewrites each email or suggests waiting. Nothing is sent.' : 'The emails below use the standard wording and are ready now. "Write with Claude" needs an API key. "Copy for Claude chat" works with your Claude account.';
  $('cards').replaceChildren(...q.list.map(x => card(x, q)));
  drawList();
}

function card(x, q) {
  const i = x.item, name = i.company || i.contact;
  const head = el('div', {}, el('div', { className: 'line' }, el('b', { textContent: name }), el('b', { textContent: C.money(i.amount) })),
    el('div', { className: 'line sub' }, el('span', { textContent: `${i.type} ${i.number}` }), el('span', { className: i.type === 'Invoice' && x.age > 0 ? 'late' : '', textContent: i.type === 'Quote' ? `sent ${C.daysText(x.age)} ago` : x.age > 0 ? `${C.daysText(x.age)} late` : x.age ? `due in ${C.daysText(-x.age)}` : 'due today' })));
  const box = el('article', {}, head); box.dataset.number = i.number;
  if (x.wait) {
    box.append(el('p', { className: 'wait', textContent: 'Claude suggests waiting: ' + x.wait }),
      el('div', { className: 'acts' }, button('Remind them anyway', () => keep(x, { wait: '' })), ...answers(i)));
    return box;
  }
  if (writing === i.number) {
    const s = el('input', { value: x.subject, maxLength: 200 }), b = el('textarea', { value: x.body, rows: 12 });
    box.append(el('label', {}, 'Subject', s), el('label', {}, 'Email', b), el('div', { className: 'acts' },
      button('Save email', () => { if (!s.value.trim() || !b.value.trim()) return say('The email needs a subject and some text.'); writing = null; keep(x, { subject: s.value.trim(), body: b.value.trim(), by: 'you' }); }, 'go'),
      button('Use standard wording', () => { writing = null; change(() => { delete drafts[i.number]; }); }), button('Cancel', () => { writing = null; draw(); })));
    return box;
  }
  box.append(el('p', { className: 'sub', textContent: { rules: 'Standard wording', claude: 'Written by Claude. Check it before you send.', you: 'Edited by you' }[x.by] }),
    el('div', { className: 'mail' }, el('b', { textContent: x.subject }), el('div', { textContent: x.body })));
  if (q.now) box.append(el('div', { className: 'acts' },
    el('a', { className: 'btn go', target: '_blank', rel: 'noopener noreferrer', href: C.mailLink(set.mail, i.email, x.subject, x.body), textContent: 'Open the email' }),
    button('I sent it', () => change(() => { data.items.find(k => k.number === i.number).log.push({ step: x.step, date: C.today() }); delete drafts[i.number]; }, 'Saved. The next reminder is timed from today.'))));
  box.append(el('div', { className: 'acts' }, button('Edit email', () => { writing = i.number; draw(); }), ...answers(i)));
  return box;
}
const status = (i, value, text) => change(() => { data.items.find(k => k.number === i.number).status = value; delete drafts[i.number]; }, text);
const answers = i => [i.type === 'Quote' ? button('They accepted', () => status(i, 'Accepted', 'Marked as accepted. Reminders have stopped.')) : button('They paid', () => status(i, 'Paid', 'Marked as paid. Reminders have stopped.')),
  button('They replied', () => status(i, 'Replied', 'Reminders have stopped, so you can answer them.'))];
const keep = (x, d) => change(() => { drafts[x.item.number] = { stamp: x.stamp, subject: x.subject, body: x.body, by: x.by, wait: x.wait, ...d }; });

$('run').onclick = async () => {
  if (!key) { show('settings'); $('k-key').focus(); return say('Add a Claude API key first, or use "Copy for Claude chat".'); }
  const entries = C.buildQueue(data, drafts).list.filter(x => x.by !== 'you' && !x.wait);
  if (!entries.length) return say('Nothing to write. You have already edited these emails.');
  running = new AbortController(); writing = null; draw(); $('step').textContent = 'Claude is reading what is due...';
  try {
    const r = await runClaude({
      key, model: set.model, entries, data, wishes: $('wishes').value.trim(), signal: running.signal,
      save: (x, d) => keep(x, { ...d, by: d.wait ? x.by : 'claude' }), onStep: t => { $('step').textContent = t; }
    });
    const over = entries.length - Math.min(entries.length, MOST);
    $('step').textContent = [`${r.drafts} written`, r.waits && `${r.waits} to hold back`, r.missed && `${r.missed} left with the standard wording`, over && `${over} not sent to Claude, because one run handles ${MOST}`].filter(Boolean).join(', ') + `. Cost about $${r.cost < 0.01 ? '0.01 or less' : r.cost.toFixed(2)}.` + (r.stop === 'refusal' ? ' Claude declined to finish.' : '');
  } catch (e) { $('step').textContent = explain(e); }
  running = null; draw();
};
$('stop').onclick = () => running?.abort();

$('ask').onclick = async () => {
  const list = C.buildQueue(data, drafts).list.filter(x => !x.wait).slice(0, MOST);
  if (!list.length) return say('Nothing is ready to copy.');
  const text = `Rewrite these payment and quote reminders for my small business. Be short, polite and direct. Use only the facts given, keep every number, amount, link and the business name exactly, and never repeat my private notes to the customer. If my notes give a good reason to wait, say so instead. Give each email a subject line.\n\n${request(list, data, $('wishes').value.trim())}`;
  try { await navigator.clipboard.writeText(text); } catch { return say('Copying is blocked in this browser.'); }
  await chrome.tabs.create({ url: 'https://claude.ai/new' });
  say('Copied. Paste it into the Claude chat, then use "Edit email" to paste each answer back.');
};

/* ---------- Invoices and quotes ---------- */

function drawList() {
  const t = C.today(), rank = i => i.status === 'Replied' ? 0 : i.status === 'Open' ? 1 : 2;
  const rows = [...data.items].sort((a, b) => rank(a) - rank(b) || C.ageOf(b, t) - C.ageOf(a, t));
  $('list').replaceChildren(...rows.map(i => {
    const wrong = i.status === 'Open' ? C.wrongWith(i, data) : '', due = i.status === 'Open' && !i.hold && !wrong && C.dueStep(i, C.historyOf(i), t) >= 0;
    const next = wrong ? 'Fix this first: ' + wrong : i.status === 'Open' ? due ? 'Reminder due' : tidy(C.nextText(i, C.historyOf(i), t)) : i.status;
    return el('article', {}, el('div', {}, el('div', { className: 'line' }, el('b', { textContent: i.company || i.contact || i.number }), el('b', { textContent: C.money(i.amount) })),
      el('p', { className: 'sub', textContent: `${i.type} ${i.number}` }), el('p', { className: wrong ? 'sub late' : 'sub', textContent: next + '.' })),
      el('div', { className: 'acts' }, button('Edit', () => edit(i)),
        i.status === 'Open' ? button(i.hold ? 'Follow up again' : "Don't follow up", () => change(() => { data.items.find(k => k.id === i.id).hold = !i.hold; })) : button('Follow up again', () => status(i, 'Open', 'Following up again.')),
        sure('Delete', () => change(() => { data.items = data.items.filter(k => k.id !== i.id); delete drafts[i.number]; }, 'Deleted.'))));
  }));
  if (!rows.length) $('list').append(el('p', { textContent: 'Add your first invoice or quote, or restore a backup in Settings.' }));
}
/** A button that needs a second press, for steps that cannot be undone. */
function sure(text, act) {
  let armed = false;
  const b = button(text, () => { if (armed) return act(); armed = true; b.textContent = 'Press again to ' + text.toLowerCase(); setTimeout(() => { armed = false; b.textContent = text; }, 5000); });
  return b;
}
const F = ['type', 'number', 'company', 'contact', 'email', 'job', 'amount', 'payer', 'link', 'notes'];
const kind = () => { const q = $('f-type').value === 'Quote'; $('dl').textContent = q ? 'Date you sent the quote' : 'Due date'; $('pw').hidden = q; };
$('f-type').onchange = kind;
function edit(i) {
  editing = i?.id ?? null; $('et').textContent = i ? 'Edit' : 'Add an invoice or quote'; $('ee').textContent = '';
  for (const k of F) $('f-' + k).value = i ? i[k] : { type: 'Invoice', payer: 'Average' }[k] || '';
  $('f-date').value = i ? i.type === 'Quote' ? i.sent : i.due : ''; kind(); $('edit').showModal();
}
/** "1,250.50", "R1 250,50" and "1250" all work. Anything unclear is 0, which is then refused. */
const number = t => { t = t.replace(/[\s$£€R]/gi, ''); if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, ''); t = t.replace(',', '.'); return /^\d{1,9}(\.\d{1,2})?$/.test(t) ? Number(t) : 0; };
$('add').onclick = () => edit(); $('cancel').onclick = () => $('edit').close();
$('ef').onsubmit = async e => {
  e.preventDefault();
  const old = data.items.find(i => i.id === editing), n = old ? { ...old } : { id: 0, status: 'Open', hold: false, log: [] };
  for (const k of F) n[k] = $('f-' + k).value.trim();
  n.amount = number(n.amount); const d = $('f-date').value, ok = /^20\d\d-/.test(d) ? d : ''; n.sent = n.type === 'Quote' ? ok : ''; n.due = n.type === 'Quote' ? '' : ok;
  const counts = { [n.number]: 1 }; for (const i of data.items) if (i.id !== editing) counts[i.number] = (counts[i.number] || 0) + 1;
  const p = C.problemWith(n, counts); if (p) { $('ee').textContent = p + '.'; return; }
  $('edit').close(); await change(() => { if (old) data.items[data.items.indexOf(old)] = n; else data.items.push(n); }, 'Saved.');
  if (!data.biz.name) show('settings');
};
$('begin').onclick = async () => { await change(() => { data = C.blank(); drafts = {}; }); fill(); show('settings'); $('b-name').focus(); };

/* ---------- Settings ---------- */

function fill() {
  $('b-name').value = data.biz.name; $('b-address').value = data.biz.address; $('b-cur').value = data.biz.cur; $('b-mail').value = set.mail;
  $('k-model').value = set.model; $('k-key').value = ''; $('k-key').placeholder = key ? 'A key is saved' : 'sk-ant-...'; $('forget').disabled = !key;
}
$('bf').onsubmit = async e => {
  e.preventDefault(); const name = $('b-name').value.trim(); $('be').textContent = name ? '' : 'Add your business name.'; if (!name) return;
  set.mail = $('b-mail').value; await put({ set });
  await change(() => { data.biz = { name, address: $('b-address').value.trim(), cur: $('b-cur').value }; }, 'Saved.');
};
$('kf').onsubmit = async e => {
  e.preventDefault(); const typed = $('k-key').value.trim(), k = typed || key;
  if (!/^sk-ant-\S{20,}$/.test(k)) { $('ke').textContent = 'That does not look like a Claude API key. It starts with sk-ant-.'; return; }
  $('ke').textContent = ''; set.model = $('k-model').value; key = k;
  await session.set({ key }); if ($('k-keep').checked) await put({ key, set }); else { await local.remove('key'); await put({ set }); }
  fill(); draw(); say($('k-keep').checked ? 'Key saved on this computer.' : 'Key saved until you close the browser.');
};
$('forget').onclick = async () => { key = ''; await local.remove('key'); await session.remove('key'); $('k-keep').checked = false; fill(); draw(); say('Key removed from this browser. To cancel it, delete it in the Claude Console too.'); };
$('save').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  el('a', { href: url, download: `invoice-backup-${C.today()}.json` }).click(); setTimeout(() => URL.revokeObjectURL(url), 1e4); say('Backup downloaded. Keep it private.');
};
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let d; try { d = C.clean(JSON.parse(await f.text())); } catch { return say('That is not a backup from this app. Nothing was changed.'); }
  await change(() => { data = d; drafts = {}; }, `Restored ${d.items.length} item${d.items.length === 1 ? '' : 's'}.`); fill();
};
$('wipe').replaceWith(Object.assign(sure('Erase everything', async () => { running?.abort(); await local.clear(); await session.clear(); key = ''; set = { mail: 'gmail', model: 'claude-opus-5-6' }; $('k-keep').checked = false; await change(() => { data = C.blank(); drafts = {}; }, 'Everything is erased from this browser.'); fill(); }), { id: 'wipe' }));

/* ---------- Start ---------- */

function show(tab) {
  for (const id of ['queue', 'items', 'settings']) $(id).hidden = id !== tab;
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-current', b.dataset.tab === tab);
  if (tab === 'settings') fill();
}
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => show(b.dataset.tab);
for (const [id, m] of Object.entries(MODELS)) $('k-model').append(el('option', { value: id, textContent: m.name }));
// Another window may change the data. Do not redraw over an email that is being edited here.
chrome.storage.onChanged.addListener(async (c, area) => { if (area === 'local' && !running && writing === null && !document.hasFocus()) { await read(); draw(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && writing === null) draw(); });
await read(); $('k-keep').checked = !!(await local.get('key')).key;
if (!(await local.get('data')).data) await put({ data });
show('queue'); draw();
