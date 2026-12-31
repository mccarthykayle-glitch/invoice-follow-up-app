// Copyright (c) 2026 Kayle McCarthy. All rights reserved. See LICENSE.md.
// The reminder rules, shared by the panel, the background check and the Claude agent.
// Everything from PLANS to nextText is the same as in ../index.html, except that money() uses the chosen currency.
// Days after the due date (invoices) or after sending (quotes) for each reminder.
var PLANS = {
  Good: [5, 14, 28],
  Average: [2, 9, 18, 30],
  Slow: [-3, 1, 5, 10, 17, 30],
  Quote: [3, 8, 15]
};
var MIN_GAP_DAYS = 4; // shortest time between two reminders about the same item
/* ---------- Rules (no Google services used here) ---------- */

function dayNumber(iso) {
  var p = String(iso).split('-').map(Number);
  return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
}
function isWeekend(iso) {
  var d = new Date(dayNumber(iso) * 86400000).getUTCDay();
  return d === 0 || d === 6;
}
function validEmail(s) { return /^[^\s@,;<>"(){}]+@[^\s@,;<>"(){}]+\.[^\s@,;<>"(){}.]{2,}$/.test(s); }
function safeLink(s) { return !s || /^https:\/\/[^\s@\/]+\.[^\s@\/]+(\/\S*)?$/i.test(s); } // no plain http, and nothing hiding the real site before an @

/** Returns a plain-English problem with the row, or '' if it is usable. */
function problemWith(item, counts) {
  if (!item.number) return 'Add a number';
  if (counts[item.number] > 1) return 'This number appears twice';
  if (item.type !== 'Invoice' && item.type !== 'Quote') return 'Type must be Invoice or Quote';
  if (!validEmail(item.email)) return 'Check the email address';
  if (!(item.amount > 0)) return 'Check the amount';
  if (!item.contact || !item.job) return 'Add the contact and job';
  if (!safeLink(item.link)) return 'The payment link must start with https:// and hold no spaces';
  if (item.type === 'Invoice' && !item.due) return 'Check the due date';
  if (item.type === 'Quote' && !item.sent) return 'Check the date sent';
  if (item.type === 'Invoice' && !PLANS[item.payer]) return 'Payer type must be Good, Average or Slow';
  if (['Open', 'Paid', 'Accepted', 'Replied', 'Check email'].indexOf(item.status) < 0) return 'Check the status';
  return '';
}
function stepsFor(item) { return item.type === 'Quote' ? PLANS.Quote : PLANS[item.payer]; }
function ageOf(item, today) { return dayNumber(today) - dayNumber(item.type === 'Quote' ? item.sent : item.due); }

/** Which reminder is due today: its position in the plan, or -1. history = {step, last}. */
function dueStep(item, history, today) {
  if (item.status !== 'Open' || item.hold || isWeekend(today)) return -1;
  var steps = stepsFor(item), age = ageOf(item, today), next = history.step + 1;
  while (next < steps.length && steps[next] < 0 && age >= 0) next++; // too late for a "due soon" note
  if (next >= steps.length || age < steps[next]) return -1;
  if (history.last && dayNumber(today) - dayNumber(history.last) < MIN_GAP_DAYS) return -1;
  return next;
}

/** Chooses today's emails: oldest first, one per customer, up to the limit. */
function planDay(items, histories, today, limit, mailedToday) {
  var seen = {}, out = [];
  (mailedToday || []).forEach(function (e) { seen[e] = true; });
  items.map(function (i) { return { item: i, step: dueStep(i, histories[i.number] || { step: -1, last: '' }, today) }; })
    .filter(function (x) { return x.step >= 0; })
    .sort(function (a, b) { return ageOf(b.item, today) - ageOf(a.item, today); })
    .forEach(function (x) {
      var key = x.item.email.toLowerCase();
      if (seen[key] || out.length >= limit) return;
      seen[key] = true; out.push(x);
    });
  return out;
}

let currency = '$';
function money(n) { return currency + Number(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',').replace(/\.00$/, ''); }
function daysText(n) { return n + (n === 1 ? ' day' : ' days'); }

/** Builds the subject and body. Edit the wording here. */
function writeEmail(item, step, today, settings) {
  var age = ageOf(item, today), last = step === stepsFor(item).length - 1;
  var what = 'invoice ' + item.number + ' for ' + money(item.amount) + ' (' + item.job + ')';
  var pay = item.link ? 'You can pay here: ' + item.link : 'If you need another copy of the invoice, just reply.';
  var subject, text;
  if (item.type === 'Quote') {
    var quote = 'our quote ' + item.number + ' for ' + item.job + ', ' + money(item.amount);
    if (last) {
      subject = 'Shall I close this quote?';
      text = "I haven't heard back about " + quote + ", so I won't email about it again.\n\nIf you would still like the work done, just reply and we'll pick it up.";
    } else if (step === 0) {
      subject = 'Any questions about your quote?';
      text = 'I wanted to check that ' + quote + ', reached you.\n\nIs there anything you would like me to explain or change?';
    } else {
      subject = 'Your quote for ' + item.job;
      text = "I'm following up on " + quote + '.\n\nWould you like to go ahead? Reply to this email and we can agree on a start date.';
    }
  } else if (age < 0) {
    subject = 'Invoice ' + item.number + ' is due in ' + daysText(-age);
    text = 'A quick note that ' + what + ' is due in ' + daysText(-age) + '.\n\n' + pay;
  } else if (last) {
    subject = 'Can we talk about invoice ' + item.number + '?';
    text = 'Your ' + what + ' is now ' + daysText(age) + " past due.\n\nThis is the last automatic reminder. We'll call you to agree on the next step, or you can reply with a time that suits you.\n\n" + pay;
  } else if (step <= 1 && age <= 14) {
    subject = 'Reminder: invoice ' + item.number;
    text = 'This is a friendly reminder that ' + what + ' was due ' + (age === 1 ? 'yesterday' : daysText(age) + ' ago') + '.\n\n' + pay + '\n\nIf you have already paid, thank you, and please ignore this.';
  } else {
    subject = 'Invoice ' + item.number + ' is ' + daysText(age) + ' past due';
    text = 'Your ' + what + ' is still unpaid and is now ' + daysText(age) + ' past due.\n\nCould you pay it this week, or reply with the date you expect to? If there is a problem with the work or the invoice, please tell us.\n\n' + pay;
  }
  var body = 'Hi ' + item.contact.split(' ')[0] + ',\n\n' + text + '\n\nThank you,\n' + settings['Business name'];
  if (item.type === 'Quote') {
    body += '\n\n--\n' + (settings['Postal address'] ? settings['Business name'] + ', ' + settings['Postal address'] + '\n' : '') +
      'Not interested? Reply "no thanks" and we won\'t email about this quote again.';
  }
  return { subject: subject.replace(/[\r\n]+/g, ' '), body: body };
}

function nextText(item, history, today) {
  if (item.status !== 'Open') return item.status === 'Replied' ? 'Stopped: answer their reply' :
    item.status === 'Check email' ? 'Stopped: the email bounced' : 'Finished';
  if (item.hold) return 'Not being chased';
  var steps = stepsFor(item);
  if (history.step >= steps.length - 1) return item.type === 'Quote' ? 'Finished: no answer' : 'Call them: reminders have finished';
  var start = dayNumber(today) + 1;
  for (var d = start; d < start + 400; d++) {
    var iso = new Date(d * 86400000).toISOString().slice(0, 10);
    if (dueStep(item, history, iso) >= 0) return 'Next reminder from ' + iso;
  }
  return '';
}

/* ---------- Data ---------- */

const pad = n => String(n).padStart(2, '0');
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const plus = (iso, n) => new Date((dayNumber(iso) + n) * 864e5).toISOString().slice(0, 10);
export const blank = () => ({ v: 1, sample: false, biz: { name: '', address: '', cur: '$' }, items: [] });

/** Everything read from storage or a backup passes through here, so a damaged or hostile file cannot add anything unexpected. */
export function clean(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.items)) throw Error('That is not a backup from this app.');
  const str = (v, n) => String(v ?? '').trim().slice(0, n), b = d.biz || {};
  const day = v => /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) ? v : '';
  const one = (v, list, other) => list.includes(v) ? v : other;
  return {
    v: 1, sample: d.sample === true,
    biz: { name: str(b.name, 80), address: str(b.address, 200), cur: one(b.cur, ['$', 'R', '£', '€'], '$') },
    items: d.items.slice(0, 5000).filter(i => i && typeof i === 'object').map((i, k) => ({
      id: k + 1, type: one(i.type, ['Quote'], 'Invoice'), number: str(i.number, 40), company: str(i.company, 80),
      contact: str(i.contact, 80), email: str(i.email, 120), job: str(i.job, 100), amount: Number(i.amount) || 0,
      sent: day(i.sent), due: day(i.due), payer: one(i.payer, ['Good', 'Average', 'Slow'], 'Average'), link: str(i.link, 300),
      notes: str(i.notes, 300), status: one(i.status, ['Open', 'Paid', 'Accepted', 'Replied'], 'Open'), hold: i.hold === true,
      log: (Array.isArray(i.log) ? i.log : []).filter(l => l && Number.isInteger(l.step) && l.step >= 0 && l.step < 9 && day(l.date))
        .map(l => ({ step: l.step, date: l.date }))
    }))
  };
}

export function examples() {
  const t = today(), item = (type, number, company, contact, job, amount, days, payer, log = [], notes = '') => ({
    type, number, company, contact, job, amount, payer, log, notes,
    email: contact.split(' ')[0].toLowerCase() + '@' + company.split(' ')[0].toLowerCase() + '.example',
    [type === 'Quote' ? 'sent' : 'due']: plus(t, days)
  });
  return clean({
    sample: true, biz: { name: 'Harbor Plumbing', address: '12 Quay Street, Portland', cur: '$' }, items: [
      item('Invoice', 'INV-1041', 'Whitlock Dental', 'Dana Whitlock', 'boiler replacement', 3850, -13, 'Slow', [{ step: 2, date: plus(t, -7) }], 'Asked us to email rather than call.'),
      item('Invoice', 'INV-1044', 'Northside Bakery', 'Marcus Reed', 'grease trap repair', 640, -4, 'Average'),
      item('Quote', 'Q-207', 'Elm Street Lofts', 'Priya Shah', 'bathroom refit', 7200, -5, 'Average'),
      item('Invoice', 'INV-1047', 'Cedar Gym', 'Tom Alvarez', 'shower valves', 910, 12, 'Good')
    ]
  });
}

export const historyOf = i => ({ step: Math.max(-1, ...i.log.map(l => l.step)), last: i.log.map(l => l.date).sort().at(-1) || '' });
const settingsOf = data => ({ 'Business name': data.biz.name, 'Postal address': data.biz.address });
export const useCurrency = data => { currency = data.biz.cur; };

/** What stops an item from being followed up, or ''. */
export function wrongWith(item, data) {
  const counts = {};
  for (const i of data.items) counts[i.number] = (counts[i.number] || 0) + 1;
  const p = problemWith(item, counts);
  if (p || item.status !== 'Open') return p;
  if (!data.biz.name) return 'Add your business name in Settings';
  return item.type === 'Quote' && !data.biz.address ? 'Add your postal address in Settings' : '';
}

/**
 * The queue: one entry for each reminder that is due, oldest first and one per customer.
 * A stored draft (from Claude or edited by the user) replaces the standard wording for that same reminder only.
 * At a weekend it shows what will be ready on Monday.
 */
export function buildQueue(data, drafts = {}, now = today()) {
  useCurrency(data);
  let day = now;
  while (isWeekend(day)) day = plus(day, 1);
  const histories = {};
  for (const i of data.items) histories[i.number] = historyOf(i);
  const mailed = data.items.filter(i => i.log.some(l => l.date === day)).map(i => i.email.toLowerCase());
  const list = planDay(data.items.filter(i => !wrongWith(i, data)), histories, day, 1e4, mailed).map(({ item, step }) => {
    const standard = writeEmail(item, step, day, settingsOf(data)), d = drafts[item.number];
    const own = d && d.stamp === stamp(item, step, day, data) ? d : null;
    return {
      item, step, standard, stamp: stamp(item, step, day, data), subject: own?.subject ?? standard.subject, body: own?.body ?? standard.body,
      by: own?.by ?? 'rules', wait: own?.wait ?? '', age: ageOf(item, day)
    };
  });
  return { day, now: day === now, list };
}
// A draft is only good for the reminder, the day and the details that it was written for.
const stamp = (i, step, day, data) => JSON.stringify([i.number, step, day, i.type, i.company, i.contact, i.email, i.job, i.amount, i.due, i.sent, i.link, data.biz]);

const FOOT = '\n\n--\n';
/** Quote emails end with the opt-out line. It is kept apart so that no rewrite can drop it. */
export function splitFooter(body) { const at = body.lastIndexOf(FOOT); return at < 0 ? [body, ''] : [body.slice(0, at), body.slice(at)]; }

/** Checks a rewritten email before it may enter the queue. Returns what is wrong, or ''. */
export function checkDraft(subject, body, entry, data) {
  const { item } = entry, all = subject + '\n' + body, amount = money(item.amount);
  if (!subject.trim() || subject.length > 120 || /[\r\n]/.test(subject)) return 'The subject must be one line of 1 to 120 characters.';
  if (body.trim().length < 40 || body.length > 1800) return 'The body must be 40 to 1800 characters.';
  if (!all.includes(item.number)) return `Include the number exactly as ${item.number}.`;
  if (!body.includes(amount)) return `Include the amount exactly as ${amount}.`;
  if (!body.includes(data.biz.name)) return `Sign it as ${data.biz.name}.`;
  if (item.link && !body.includes(item.link)) return `Include the payment link exactly as ${item.link}.`;
  const rest = item.link ? all.split(item.link).join(' ') : all;
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|app|link|info|biz|za)\b/i.test(rest.split(data.biz.name).join(' ').split(item.job).join(' '))) return 'Leave out every web address except the payment link you were given.';
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(rest)) return 'Leave out email addresses.';
  const other = data.items.find(i => i.number !== item.number && i.number.length > 3 && !item.number.includes(i.number) && all.includes(i.number));
  return other ? 'This mentions another customer\'s item. Write only about ' + item.number + '.' : '';
}

/** The page that opens the email, ready to check and send. */
export function mailLink(app, to, subject, body) {
  const e = encodeURIComponent;
  if (app === 'outlook') return `https://outlook.office.com/mail/deeplink/compose?to=${e(to)}&subject=${e(subject)}&body=${e(body)}`;
  if (app === 'outlook-personal') return `https://outlook.live.com/mail/0/deeplink/compose?to=${e(to)}&subject=${e(subject)}&body=${e(body)}`;
  if (app === 'other') return `mailto:${e(to)}?subject=${e(subject)}&body=${e(body.replace(/\n/g, '\r\n'))}`;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${e(to)}&su=${e(subject)}&body=${e(body)}`;
}

export { dayNumber, isWeekend, problemWith, ageOf, money, daysText, nextText, writeEmail, dueStep };
