// Copyright (c) 2026 Kayle McCarthy. All rights reserved. See LICENSE.md.
// Checks every hour which reminders are due and shows the number on the toolbar button. It sends nothing.
import { buildQueue, clean } from './core.js';

async function check() {
  const { data, drafts } = await chrome.storage.local.get(['data', 'drafts']);
  let n = 0;
  if (data && !data.sample) try { const q = buildQueue(clean(data), drafts); n = q.now ? q.list.filter(x => !x.wait).length : 0; } catch { /* damaged data: the panel shows it */ }
  await chrome.action.setBadgeBackgroundColor({ color: '#1240e0' });
  await chrome.action.setBadgeText({ text: n ? String(n) : '' });
}
const start = async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  if (!await chrome.alarms.get('check')) await chrome.alarms.create('check', { periodInMinutes: 60 });
  await check();
};
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(check);
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.data || c.drafts)) check(); });
