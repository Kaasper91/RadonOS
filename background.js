/**
 * RadonOS service worker.
 *
 * Responsibilities that must outlive a tab:
 *  - installation defaults + context menus + commands
 *  - optional taskbar badge clock (alarm driven)
 *  - OS-level notifications and link hand-off to the desktop tab
 *  - a tiny message bridge for the new tab page
 */
import { DEFAULT_SETTINGS } from './shared/settings.js';
import { clearLegacyFrameRule, isRadonPageUrl, syncFrameRules } from './shared/framePolicy.js';
import { MAX_BOOKMARKS, normalizeAddress, urlKey } from './shared/browserLinks.js';

const NEWTAB_PATH = 'newtab/index.html';
const BADGE_ALARM = 'radonos-badge-tick';
const ICON = 'icons/icon-128.png';

const newtabUrl = (params = {}) => {
  const url = new URL(chrome.runtime.getURL(NEWTAB_PATH));
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') url.searchParams.set(key, value);
  }
  return url.toString();
};

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function openDesktop(params) {
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((tab) => tab.url?.endsWith('/newtab/index.html'));
  if (existing && !Object.keys(params).length) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url: newtabUrl(params) });
}

async function updateBadge() {
  const settings = await getSettings();
  if (!settings.badgeClock) {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }
  const now = new Date();
  const text = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: !settings.clock24,
  });
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: '#5b9dff' });
}

/* ----------------------------------------------- frame header stripping */
let frameSyncChain = Promise.resolve();

async function radonTabsForRules(extraTabId = null) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    /* tabs unavailable: fall back to the sender below */
  }
  const ids = (tabs || [])
    .filter((tab) => isRadonPageUrl(tab?.url))
    .map((tab) => tab.id);
  if (Number.isInteger(extraTabId) && extraTabId >= 0) ids.push(extraTabId);
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id >= 0))];
}

/**
 * Keep session rule 4241 pointed at the tabs that show RadonOS. Serialized so
 * quick tab switches cannot leave a stale tab id behind.
 */
function syncFrameRulesForOpenTabs(extraTabId = null) {
  const run = async () => {
    const ids = await radonTabsForRules(extraTabId);
    return syncFrameRules({ tabIds: ids });
  };
  frameSyncChain = frameSyncChain.then(run, run);
  return frameSyncChain;
}

chrome.tabs.onCreated?.addListener?.(() => { void syncFrameRulesForOpenTabs(); });
chrome.tabs.onUpdated?.addListener?.((_tabId, changeInfo) => {
  if (changeInfo?.url) void syncFrameRulesForOpenTabs();
});
chrome.tabs.onRemoved?.addListener?.(() => { void syncFrameRulesForOpenTabs(); });
// Reconcile as soon as the worker wakes so tab ids left over from before a
// worker restart are pruned even when no startup/install event fires.
void syncFrameRulesForOpenTabs();

async function saveBookmark(url, title) {
  if (!url) return { ok: false };
  const settings = await getSettings();
  const bookmarks = Array.isArray(settings.bookmarks) ? settings.bookmarks : [];
  if (bookmarks.some((b) => urlKey(b.url) === urlKey(url))) return { ok: true, duplicate: true };
  bookmarks.unshift({
    id: crypto.randomUUID(),
    title: (title || url).slice(0, 80),
    url,
  });
  await chrome.storage.local.set({
    settings: { ...settings, bookmarks: bookmarks.slice(0, MAX_BOOKMARKS) },
  });
  return { ok: true };
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) {
    await chrome.storage.local.set({
      settings: { ...DEFAULT_SETTINGS, installedAt: Date.now() },
    });
  }

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'radonos-open-link',
      title: 'Open link in RadonOS',
      contexts: ['link'],
    });
    chrome.contextMenus.create({
      id: 'radonos-save-link',
      title: 'Save link to RadonOS bookmarks',
      contexts: ['link'],
    });
    chrome.contextMenus.create({
      id: 'radonos-save-page',
      title: 'Save page to RadonOS bookmarks',
      contexts: ['page'],
    });
    chrome.contextMenus.create({
      id: 'radonos-open-page',
      title: 'Open this page in RadonOS Browser',
      contexts: ['page'],
    });
    chrome.contextMenus.create({
      id: 'radonos-open-selection',
      title: 'Open “%s” in RadonOS Browser',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: 'radonos-open',
      title: 'Open RadonOS',
      contexts: ['page', 'action'],
    });
  });

  chrome.alarms.create(BADGE_ALARM, { periodInMinutes: 1 });
  // Earlier versions installed a profile-wide dynamic rule; replace it with the
  // session rule that only touches RadonOS tabs.
  await clearLegacyFrameRule();
  if (details.reason === 'install') {
    await openDesktop();
  }
  await syncFrameRulesForOpenTabs();
  await updateBadge();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(BADGE_ALARM, { periodInMinutes: 1 });
  void clearLegacyFrameRule();
  void syncFrameRulesForOpenTabs();
  void updateBadge();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === BADGE_ALARM) void updateBadge();
});

chrome.action.onClicked.addListener(() => {
  void openDesktop();
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'open-radonos') void openDesktop();
});

// Type `radon` in the address bar, then a site address or search terms.
chrome.omnibox?.onInputEntered?.addListener?.((text) => {
  const target = normalizeAddress(String(text || '').trim());
  if (target) void openDesktop({ app: 'browser', url: target });
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === 'radonos-open-link' && info.linkUrl) {
    await openDesktop({ app: 'browser', url: info.linkUrl });
  }
  if (info.menuItemId === 'radonos-save-link' && info.linkUrl) {
    const res = await saveBookmark(info.linkUrl, info.selectionText);
    chrome.notifications.create({
      type: 'basic',
      iconUrl: ICON,
      title: res.duplicate ? 'Already bookmarked' : 'Saved to RadonOS',
      message: info.linkUrl.slice(0, 120),
      silent: true,
    });
  }
  if (info.menuItemId === 'radonos-save-page' && info.pageUrl) {
    await saveBookmark(info.pageUrl, info.selectionText || 'Saved page');
    chrome.notifications.create({
      type: 'basic',
      iconUrl: ICON,
      title: 'Saved to RadonOS',
      message: (info.pageUrl || '').slice(0, 120),
      silent: true,
    });
  }
  if (info.menuItemId === 'radonos-open-page' && info.pageUrl) {
    await openDesktop({ app: 'browser', url: info.pageUrl });
  }
  if (info.menuItemId === 'radonos-open-selection' && info.selectionText) {
    const target = normalizeAddress(info.selectionText);
    if (target) await openDesktop({ app: 'browser', url: target });
  }
  if (info.menuItemId === 'radonos-open') {
    await openDesktop();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { type } = message || {};

  if (type === 'OPEN_APP') {
    openDesktop({ app: message.app, ...(message.params || {}) })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (type === 'OPEN_URL') {
    chrome.tabs.create({ url: message.url })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (type === 'NOTIFY') {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: ICON,
      title: message.title || 'RadonOS',
      message: message.body || '',
      silent: !!message.silent,
    });
    sendResponse({ ok: true });
    return false;
  }

  if (type === 'SAVE_BOOKMARK') {
    saveBookmark(message.url, message.title)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (type === 'GET_TABS') {
    chrome.tabs.query({})
      .then((tabs) => sendResponse({
        ok: true,
        tabs: tabs
          .filter((t) => t.url && !/^(chrome|edge|about|devtools|view-source|chrome-extension):/i.test(t.url))
          .map((t) => ({ id: t.id, title: t.title, url: t.url, active: t.active })),
      }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (type === 'FRAME_UNLOCK') {
    // The Browser asks before it loads a frame: make sure this tab is covered
    // by the session rule. `ok: false` means headers cannot be stripped here
    // (unsupported browser); the Browser then shows its in-page notice.
    syncFrameRulesForOpenTabs(sender?.tab?.id ?? null)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, reason: String(err) }));
    return true;
  }

  if (type === 'SET_BADGE') {
    chrome.action.setBadgeText({ text: message.text || '' });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
