import { icon } from '../../shared/icons.js';
import { QUICK_LINKS } from '../../shared/registry.js';
import { actionForEvent, comboFor, kbdHtml, paintShortcutHints } from '../../shared/shortcuts.js';
import { loadSettings, getSettings, updateSettings, onSettingsChange } from '../../shared/settings.js';
import { initTheme } from '../../shared/theme.js';
import { paintIcons, toast, escapeHtml, emptyState } from '../../shared/ui.js';
import { isExtension, tabs as browserTabs } from '../../shared/platform.js';
import { isEmbedDenied, isProxyUrl, proxyTarget, proxyUrl } from '../../shared/browserProxy.js';
import * as FS from '../../shared/fs.js';
import {
  addressesFromInput, extractUrls, hostLabel, isHttpUrl, isLocalPageUrl, localPageName,
  localPageUrl, mergeBookmarks, normalizeAddress, parseBookmarkFile,
  parseShortcutFile, titleFromUrl, urlKey,
} from '../../shared/browserLinks.js';
import { createLibrary } from './library.js';

const $ = (selector) => document.querySelector(selector);

const home = $('#home');
const blocked = $('#blocked');
const address = $('#address');
const strip = $('#tab-strip');
const frameLayer = $('#frame-layer');

const STANDARD_SANDBOX = 'allow-scripts allow-forms allow-popups allow-downloads allow-same-origin allow-popups-to-escape-sandbox';
const LOCAL_SANDBOX = 'allow-scripts allow-forms allow-popups allow-modals';

/**
 * Tabs own their own frame and history, so switching does not reload the page
 * and every tab keeps its own back/forward stack. Every site is drawn in its
 * own tab inside this window; nothing opens a separate popup for it.
 */
const tabList = [];
let activeId = null;
let seq = 0;
let library = null;

/* ------------------------------------------------------------- utilities */
function normalize(input) {
  return normalizeAddress(input);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

const activeTab = () => tabList.find((tab) => tab.id === activeId) || null;

function tabTitle(tab) {
  if (tab.local) return tab.local.name || 'Local page';
  if (isLocalPageUrl(tab.url)) return localPageName(tab.url) || 'Local page';
  if (tab.pageTitle) return tab.pageTitle;
  const host = hostOf(tab.blockedUrl || tab.url).replace(/^www\./, '');
  return host || 'New tab';
}

function setStatus(text, { url = '' } = {}) {
  $('#status-text').textContent = text;
  $('#status-url').textContent = url;
}

function setLoading(loading) {
  $('#address-loading').hidden = !loading;
  $('#nav-reload').classList.toggle('spinning', loading);
}

function shortLabel(url) {
  return String(url || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
}

/* ------------------------------------------------------------------ tabs */
function createTab() {
  const frame = document.createElement('iframe');
  frame.className = 'browser-frame';
  frame.hidden = true;
  frame.referrerPolicy = 'no-referrer';
  frame.setAttribute('sandbox', STANDARD_SANDBOX);
  frame.setAttribute('allow', 'fullscreen; clipboard-read; clipboard-write; autoplay; encrypted-media; picture-in-picture');
  frameLayer.append(frame);

  const tab = {
    id: `tab-${++seq}`,
    url: null,
    pageTitle: '',
    blockedUrl: null,
    blockedReason: '',
    local: null,
    localPages: new Map(),
    objectUrl: null,
    history: [],
    index: -1,
    loading: false,
    slow: false,
    timeout: null,
    frame,
  };
  frame.addEventListener('load', () => onFrameLoad(tab));
  tabList.push(tab);
  return tab;
}

function newTab(url = '') {
  const tab = createTab();
  activateTab(tab.id);
  if (url) void navigate(url, { tab });
  else showHome(tab);
  return tab;
}

function closeTab(id) {
  const index = tabList.findIndex((tab) => tab.id === id);
  if (index < 0) return;
  const [tab] = tabList.splice(index, 1);
  clearTimeout(tab.timeout);
  tab.frame.remove();
  if (tab.objectUrl) URL.revokeObjectURL(tab.objectUrl);
  const wasShowing = tab.url || tab.blockedUrl;
  if (wasShowing && !isLocalPageUrl(tab.url)) {
    library?.recordClosed(tab.blockedUrl || tab.url, tabTitle(tab));
  }
  if (activeId !== id) {
    drawTabs();
    return;
  }
  const next = tabList[index] || tabList[index - 1];
  if (next) activateTab(next.id);
  else newTab();
}

function drawTabs() {
  const newTabCombo = comboFor('browser.newTab');
  strip.innerHTML = tabList.map((tab) => `
    <div class="tab${tab.id === activeId ? ' active' : ''}" data-tab="${tab.id}" role="tab" tabindex="${tab.id === activeId ? '0' : '-1'}"
         aria-selected="${tab.id === activeId}" title="${escapeHtml(tab.url || tab.blockedUrl || 'New tab')}">
      <span class="tab-title">${escapeHtml(tabTitle(tab))}</span>
      <button class="tab-close" data-close="${tab.id}" title="Close tab" aria-label="Close tab" tabindex="-1">${icon('close', { size: 12 })}</button>
    </div>`).join('')
    + `<button class="tab-new" id="tab-new" title="${escapeHtml(newTabCombo ? `New tab (${newTabCombo})` : 'New tab')}" aria-label="New tab">${icon('plus', { size: 14 })}</button>`;
}

function renderView(tab) {
  const hasPage = !!tab.url || !!tab.blockedUrl;
  home.hidden = hasPage;
  blocked.hidden = !tab.blockedUrl;
  tab.frame.hidden = !(hasPage && !tab.blockedUrl);
  $('#embed-warning').hidden = !tab.slow;
  if (tab.blockedUrl) renderBlocked(tab);
  if (!hasPage) renderHome();
}

function activateTab(id) {
  const tab = tabList.find((entry) => entry.id === id);
  if (!tab) return;
  activeId = id;
  for (const other of tabList) other.frame.hidden = true;

  const shownUrl = tab.url || tab.blockedUrl || '';
  address.value = shownUrl;
  $('#address-shell').classList.toggle('secure', (tab.url || '').startsWith('https://'));
  renderView(tab);
  drawTabs();
  updateNavButtons();
  setLoading(tab.loading);
  syncBookmarkButton();
  if (tab.blockedUrl) {
    setStatus(blockedStatus(tab), { url: tab.blockedUrl });
  } else if (isLocalPageUrl(tab.url)) {
    setStatus(tab.loading ? 'Loading…' : 'Local page', { url: localPageName(tab.url) });
  } else if (tab.url) {
    setStatus(tab.loading ? 'Loading…' : 'Loaded', { url: tab.url });
  } else {
    setStatus('Home');
  }
}

/* -------------------------------------------------------------- bookmarks */
function currentPageUrl() {
  const tab = activeTab();
  const url = tab?.url || tab?.blockedUrl || '';
  return url && !isLocalPageUrl(url) ? url : '';
}

function isBookmarked(url) {
  if (!url) return false;
  const key = urlKey(url);
  return (getSettings().bookmarks || []).some((bookmark) => urlKey(bookmark.url) === key);
}

function syncBookmarkButton() {
  const button = $('#bookmark');
  if (!button) return;
  const tab = activeTab();
  const url = currentPageUrl();
  const active = isBookmarked(url);
  button.classList.toggle('active', active);
  button.setAttribute('aria-pressed', String(active));
  let title = 'Add bookmark';
  if (isLocalPageUrl(tab?.url)) title = 'Local pages cannot be bookmarked';
  else if (active) title = 'Remove bookmark';
  else if (url) title = 'Bookmark this page';
  button.title = title;
  button.setAttribute('aria-label', title);
  button.innerHTML = icon('star', { size: 16 });
}

async function toggleBookmark() {
  const tab = activeTab();
  if (isLocalPageUrl(tab?.url)) {
    toast('Local pages cannot be bookmarked', { type: 'info', iconName: 'info' });
    return;
  }
  const url = currentPageUrl();
  if (!url) {
    void library?.addBookmark();
    return;
  }
  const bookmarks = getSettings().bookmarks || [];
  const existing = bookmarks.find((bookmark) => urlKey(bookmark.url) === urlKey(url));
  if (existing) {
    await updateSettings({ bookmarks: bookmarks.filter((bookmark) => bookmark.id !== existing.id) });
    toast('Bookmark removed', { iconName: 'star' });
    return;
  }
  const result = mergeBookmarks(bookmarks, [{ title: titleFromUrl(url), url }]);
  if (!result.added) {
    toast('Already bookmarked', { type: 'info', iconName: 'star' });
    return;
  }
  await updateSettings({ bookmarks: result.bookmarks });
  const saved = result.bookmarks[result.bookmarks.length - 1];
  toast(`Bookmarked ${saved?.title || hostLabel(url)}`, { type: 'success', iconName: 'star' });
}

/* ------------------------------------------------------------ navigation */
function showHome(tab = activeTab()) {
  if (!tab) return;
  clearTimeout(tab.timeout);
  if (tab.objectUrl) {
    URL.revokeObjectURL(tab.objectUrl);
    tab.objectUrl = null;
  }
  tab.local = null;
  tab.url = null;
  tab.pageTitle = '';
  tab.blockedUrl = null;
  tab.blockedReason = '';
  tab.loading = false;
  tab.slow = false;
  tab.frame.hidden = true;
  tab.frame.setAttribute('sandbox', STANDARD_SANDBOX);
  tab.frame.src = 'about:blank';

  if (tab.id !== activeId) return;
  address.value = '';
  $('#address-shell').classList.remove('secure');
  renderView(tab);
  drawTabs();
  setLoading(false);
  setStatus('Home');
  updateNavButtons();
  syncBookmarkButton();
}

/** Remembered Blob for a local page address, so Back/Forward can render it again. */
function localEntryFor(tab, url) {
  if (!tab || !isLocalPageUrl(url)) return null;
  const stored = tab.localPages?.get(url);
  if (stored) return stored;
  if (tab.local && localPageUrl(tab.local.name) === url) return tab.local;
  return null;
}

/** Show a local .html page (from Files or a drop) inside a sandboxed tab. */
function renderLocalPage(tab, { push = true, url = '' } = {}) {
  const label = url || (tab?.local ? localPageUrl(tab.local.name) : '');
  const entry = localEntryFor(tab, label);
  if (!entry) return false;
  clearTimeout(tab.timeout);
  if (push) {
    tab.history = tab.history.slice(0, tab.index + 1);
    tab.history.push(label);
    tab.index = tab.history.length - 1;
  }
  tab.local = entry;
  tab.url = label;
  tab.pageTitle = '';
  tab.blockedUrl = null;
  tab.blockedReason = '';
  tab.slow = false;
  tab.loading = true;
  if (tab.objectUrl) URL.revokeObjectURL(tab.objectUrl);
  tab.objectUrl = URL.createObjectURL(new Blob([entry.blob], { type: 'text/html' }));
  tab.frame.setAttribute('sandbox', LOCAL_SANDBOX);
  tab.frame.hidden = false;
  tab.frame.src = tab.objectUrl;

  if (tab.id === activeId) {
    address.value = label;
    $('#address-shell').classList.remove('secure');
    renderView(tab);
    setLoading(true);
    setStatus('Loading…', { url: entry.name });
    drawTabs();
    updateNavButtons();
    syncBookmarkButton();
  }
  return true;
}

function openLocalInTab(file, tab) {
  if (!tab) return null;
  const name = file?.name || 'page.html';
  const entry = { name, blob: file };
  const label = localPageUrl(name);
  if (!tab.localPages) tab.localPages = new Map();
  tab.localPages.set(label, entry);
  if (tab.id !== activeId) activateTab(tab.id);
  renderLocalPage(tab, { push: true, url: label });
  return tab;
}

/** Open a local .html file (or a .url / .webloc shortcut from the VFS). */
async function openPathInTab(path, tab) {
  try {
    const node = await FS.resolvePath(path);
    if (!node || node.kind !== 'file') {
      showHome(tab);
      return;
    }
    const blob = await FS.readBlob(node.id);
    const lower = node.name.toLowerCase();
    if (lower.endsWith('.html') || lower.endsWith('.htm') || node.mime === 'text/html') {
      openLocalInTab(new File([blob], node.name, { type: 'text/html' }), tab);
      return;
    }
    if (lower.endsWith('.url') || lower.endsWith('.webloc') || lower.endsWith('.desktop')) {
      const url = parseShortcutFile(node.name, await blob.text());
      if (url) {
        if (tab.id !== activeId) activateTab(tab.id);
        void navigate(url, { tab });
        return;
      }
    }
    showHome(tab);
  } catch {
    showHome(tab);
  }
}

function blockedStatus(tab) {
  if (tab.blockedReason === 'signin') return 'Needs a real tab';
  if (tab.blockedReason === 'proxy') return 'Could not load this site';
  return 'Blocked from embedding';
}

function renderBlocked(tab) {
  const url = tab.blockedUrl;
  const host = `<code>${escapeHtml(hostOf(url))}</code>`;
  if (tab.blockedReason === 'signin') {
    $('#blocked-title').textContent = 'This page needs a real tab';
    $('#blocked-text').innerHTML = `${host} is a sign-in or payment page. It cannot run inside the Browser window. Open it in a new tab to continue.`;
  } else if (tab.blockedReason === 'proxy') {
    $('#blocked-title').textContent = 'This site could not open here';
    $('#blocked-text').innerHTML = `${host} did not load through the Browser proxy. Try again, or open it in a new tab.`;
  } else {
    $('#blocked-title').textContent = 'This site blocks embedding';
    $('#blocked-text').innerHTML = `${host} refuses to open inside another window. Open it in a new tab, or try again.`;
  }
}

function showBlocked(tab, url, { reason = 'policy' } = {}) {
  tab.blockedUrl = url;
  tab.blockedReason = reason;
  tab.loading = false;
  tab.slow = false;
  tab.frame.hidden = true;
  tab.frame.src = 'about:blank';
  clearTimeout(tab.timeout);

  if (tab.id !== activeId) return;
  renderView(tab);
  drawTabs();
  setLoading(false);
  setStatus(blockedStatus(tab), { url });
  updateNavButtons();
  syncBookmarkButton();
}

async function navigate(rawUrl, { push = true, force = false, tab = activeTab() } = {}) {
  if (!tab) return;
  if (isLocalPageUrl(rawUrl)) {
    if (localEntryFor(tab, rawUrl)) {
      if (tab.id !== activeId) activateTab(tab.id);
      renderLocalPage(tab, { push, url: rawUrl });
    }
    return;
  }
  const url = normalize(rawUrl);
  if (!url || !tab) return;
  clearTimeout(tab.timeout);
  tab.slow = false;

  if (push) {
    tab.history = tab.history.slice(0, tab.index + 1);
    tab.history.push(url);
    tab.index = tab.history.length - 1;
    if (isHttpUrl(url)) library?.recordVisit(url, hostLabel(url));
  }
  tab.url = url;
  tab.pageTitle = '';
  tab.blockedUrl = null;
  tab.blockedReason = '';

  const visible = tab.id === activeId;
  if (visible) {
    address.value = url;
    $('#address-shell').classList.toggle('secure', url.startsWith('https://'));
    blocked.hidden = true;
    home.hidden = true;
    $('#embed-warning').hidden = true;
    syncBookmarkButton();
  }

  // Sign-in and payment walls cannot run inside any frame: show the notice
  // with an "Open in new tab" button straight away.
  if (!force && isEmbedDenied(url)) {
    showBlocked(tab, url, { reason: 'signin' });
    return;
  }

  // Every other site loads through the RadonOS proxy worker, which fetches
  // the page server side without frame-blocking headers.
  tab.frame.setAttribute('sandbox', STANDARD_SANDBOX);
  tab.frame.hidden = false;
  tab.frame.src = proxyUrl(url);
  tab.loading = true;
  if (visible) {
    setLoading(true);
    drawTabs();
    setStatus('Loading…', { url });
    updateNavButtons();
  }

  tab.timeout = setTimeout(() => {
    if (!tab.loading) return;
    tab.loading = false;
    tab.slow = true;
    if (tab.id !== activeId) return;
    setLoading(false);
    $('#embed-warning').hidden = false;
    setStatus('Taking longer than expected', { url });
  }, 8000);
}

/** Open whatever was typed, pasted or dropped: URLs open, prose searches. */
function openAddressInput(raw, { tab = null, forceNewTab = false } = {}) {
  const urls = addressesFromInput(raw);
  if (!urls.length) return;
  const start = tab || (forceNewTab ? newTab() : (activeTab() || newTab()));
  void navigate(urls[0], { tab: start });
  for (const extra of urls.slice(1)) void navigate(extra, { tab: newTab() });
}

function onFrameLoad(tab) {
  clearTimeout(tab.timeout);
  tab.loading = false;
  tab.slow = false;
  if (tab.id !== activeId) return;
  setLoading(false);
  $('#embed-warning').hidden = true;
  if (!tab.frame.hidden) {
    if (isLocalPageUrl(tab.url)) setStatus('Local page', { url: localEntryFor(tab, tab.url)?.name || localPageName(tab.url) });
    else setStatus('Loaded', { url: tab.url || '' });
  }
}

/* ------------------------------------------------------ proxied pages */
/**
 * Pages loaded through the proxy talk to the Browser with postMessage:
 *   navigate — the visitor clicked a link (or window.open): open it in this tab
 *              or a new RadonOS tab and acknowledge so the page does not also
 *              navigate its own frame.
 *   push     — a single-page app changed its route: keep the address bar and
 *              history in step.
 *   ready    — the page (or its redirect) settled: sync address, title and the
 *              tab's history entry.
 *   error    — the proxy could not load the site: show the notice with the
 *              "Open in new tab" button.
 */
function tabForSource(source) {
  return tabList.find((tab) => tab.frame.contentWindow === source) || null;
}

function syncTabUrl(tab, incoming, { replace = false } = {}) {
  if (!tab || isLocalPageUrl(tab.url)) return;
  // Never put the proxy's own address in the address bar.
  const rawUrl = isProxyUrl(incoming) ? proxyTarget(incoming) : incoming;
  if (!isHttpUrl(rawUrl)) return;
  const url = normalize(rawUrl);
  if (!url || url === tab.url) return;
  if (replace && tab.index >= 0) {
    tab.history[tab.index] = url;
  } else {
    tab.history = tab.history.slice(0, tab.index + 1);
    tab.history.push(url);
    tab.index = tab.history.length - 1;
    library?.recordVisit(url, hostLabel(url));
  }
  tab.url = url;
  if (tab.id === activeId) {
    address.value = url;
    $('#address-shell').classList.toggle('secure', url.startsWith('https://'));
    updateNavButtons();
  }
  drawTabs();
}

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object' || !data.__radon) return;
  const tab = tabForSource(event.source);
  if (!tab) return;
  switch (data.__radon) {
    case 'navigate': {
      const url = normalize(String(data.url || ''));
      if (!url || !isHttpUrl(url)) return;
      if (data.target === '_blank') {
        newTab(url);
      } else {
        try { event.source.postMessage({ __radon: 'ack' }, '*'); } catch { /* frame is gone */ }
        void navigate(url, { tab });
      }
      break;
    }
    case 'push': {
      syncTabUrl(tab, data.url, { replace: !!data.replace });
      break;
    }
    case 'ready': {
      if (data.url && isHttpUrl(data.url)) {
        syncTabUrl(tab, data.url, { replace: true });
      }
      if (typeof data.title === 'string' && data.title.trim() && data.title.trim() !== tab.pageTitle) {
        tab.pageTitle = data.title.trim();
        drawTabs();
      }
      break;
    }
    case 'error': {
      const url = isHttpUrl(data.url) ? data.url : (tab.url || '');
      if (url) showBlocked(tab, url, { reason: 'proxy' });
      break;
    }
    default: break;
  }
});

function goBack() {
  const tab = activeTab();
  if (!tab || tab.index <= 0) return;
  tab.index -= 1;
  void navigate(tab.history[tab.index], { push: false, force: true, tab });
}

function goForward() {
  const tab = activeTab();
  if (!tab || tab.index >= tab.history.length - 1) return;
  tab.index += 1;
  void navigate(tab.history[tab.index], { push: false, force: true, tab });
}

function reload() {
  const tab = activeTab();
  if (!tab) return;
  if (isLocalPageUrl(tab.url) && localEntryFor(tab, tab.url)) {
    renderLocalPage(tab, { push: false, url: tab.url });
    return;
  }
  const target = tab.url || tab.blockedUrl;
  if (!target) return;
  if (tab.blockedUrl) {
    void navigate(target, { push: false, tab });
    return;
  }
  const url = tab.url;
  tab.frame.src = 'about:blank';
  setTimeout(() => navigate(url, { push: false, tab }), 60);
}

function updateNavButtons() {
  const tab = activeTab();
  $('#nav-back').disabled = !tab || tab.index <= 0;
  $('#nav-forward').disabled = !tab || tab.index >= tab.history.length - 1;
}

/* ------------------------------------------------------------------ home */
function quickCard(link) {
  return `
    <button class="quick-card" type="button" data-url="${escapeHtml(link.url)}" title="${escapeHtml(link.url)} (Ctrl-click for a new tab)">
      <span class="quick-icon">${icon(link.icon || 'globe', { size: 16 })}</span>
      <span class="quick-text">
        <span class="quick-name">${escapeHtml(link.name)}</span>
        <span class="quick-note">${escapeHtml(link.note || shortLabel(link.url))}</span>
      </span>
    </button>`;
}

function renderHome() {
  const bookmarkGrid = $('#bookmark-grid');
  const quickGrid = $('#quick-grid');
  if (!bookmarkGrid || !quickGrid) return;
  const bookmarks = getSettings().bookmarks || [];
  bookmarkGrid.innerHTML = bookmarks.map((bookmark) => quickCard({
    name: bookmark.title,
    url: bookmark.url,
    icon: 'star',
    note: shortLabel(bookmark.url),
  })).join('');
  bookmarkGrid.hidden = !bookmarks.length;
  const empty = $('#bookmark-empty');
  if (empty) {
    empty.hidden = !!bookmarks.length;
    if (bookmarks.length) {
      empty.innerHTML = '';
    } else if (!empty.innerHTML.trim()) {
      empty.innerHTML = emptyState(
        'star',
        'No bookmarks yet',
        'Add a site, or import bookmarks from your browser.',
        '<button class="ros-btn sm" type="button" data-home-empty="add">Add bookmark</button>'
        + '<button class="ros-btn sm ghost" type="button" data-home-empty="import">Import</button>',
      );
      empty.querySelector('[data-home-empty="add"]')?.addEventListener('click', () => $('#home-add-bookmark')?.click());
      empty.querySelector('[data-home-empty="import"]')?.addEventListener('click', () => $('#home-import-bookmarks')?.click());
    }
  }

  const taken = new Set(bookmarks.map((bookmark) => urlKey(bookmark.url)));
  const suggestions = QUICK_LINKS.filter((link) => !taken.has(urlKey(link.url)));
  quickGrid.innerHTML = suggestions.map(quickCard).join('');
  const quickSection = $('#quick-section');
  if (quickSection) quickSection.hidden = !suggestions.length;
}

/* ------------------------------------------------------------------ drop */
function droppedUrlsFromHtml(html) {
  const source = String(html || '');
  const anchor = source.match(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i);
  if (!anchor) return [];
  const href = anchor[1].replace(/&amp;/g, '&').trim();
  if (/^(?:javascript|data|place):/i.test(href)) return [];
  return extractUrls(href);
}

async function openDroppedFiles(files, { forceNewTab = false } = {}) {
  const items = [];
  const bookmarks = [];
  for (const file of files) {
    const name = file.name || '';
    const lower = name.toLowerCase();
    try {
      if (lower.endsWith('.url') || lower.endsWith('.webloc') || lower.endsWith('.desktop')) {
        const url = parseShortcutFile(name, await file.text());
        if (url) items.push({ type: 'url', url });
        else toast(`${name}: no website address found`, { type: 'info', iconName: 'info' });
        continue;
      }
      if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        const text = await file.text();
        if (/NETSCAPE-Bookmark-file/i.test(text)) {
          bookmarks.push(...parseBookmarkFile(name, text));
          continue;
        }
        items.push({ type: 'local', file });
        continue;
      }
      if (lower.endsWith('.json')) {
        const text = await file.text();
        const parsed = parseBookmarkFile(name, text);
        if (parsed.length) {
          bookmarks.push(...parsed);
          continue;
        }
        for (const url of extractUrls(text)) items.push({ type: 'url', url });
        continue;
      }
      if (lower.endsWith('.txt')) {
        const text = await file.text();
        const urls = extractUrls(text);
        for (const url of urls) items.push({ type: 'url', url });
        if (!urls.length) toast(`${name}: no links found`, { type: 'info', iconName: 'info' });
        continue;
      }
      toast(`${name}: drop a web page, .url shortcut, bookmark file or list of links`, { type: 'info', iconName: 'info' });
    } catch {
      toast(`${name}: could not read that file`, { type: 'error', iconName: 'alert' });
    }
  }
  if (bookmarks.length) await library?.commitImport(bookmarks);
  if (!items.length) return;
  let first = true;
  for (const item of items) {
    let target;
    if (first && !forceNewTab) target = activeTab() || newTab();
    else target = newTab();
    first = false;
    if (item.type === 'url') void navigate(item.url, { tab: target });
    else openLocalInTab(item.file, target);
  }
}

async function handleDrop(dataTransfer, { forceNewTab = false } = {}) {
  if (!dataTransfer) return;
  const files = [...(dataTransfer.files || [])];
  if (files.length) {
    await openDroppedFiles(files, { forceNewTab });
    return;
  }
  const uriList = String(dataTransfer.getData('text/uri-list') || '')
    .split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#')).join('\n');
  let text = uriList || String(dataTransfer.getData('text/plain') || '').trim();
  let urls = extractUrls(text);
  if (!urls.length) {
    urls = droppedUrlsFromHtml(dataTransfer.getData('text/html'));
    if (urls.length) text = urls[0];
  }
  if (!urls.length) {
    if (!text) {
      // Some pages only put text in text/html while dragging a selection.
      text = String(dataTransfer.getData('text/html') || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    if (!text) return;
    const target = normalizeAddress(text);
    if (!target) return;
    if (forceNewTab) newTab(target);
    else void navigate(target);
    return;
  }
  const start = forceNewTab ? newTab() : (activeTab() || newTab());
  void navigate(urls[0], { tab: start });
  for (const extra of urls.slice(1)) void navigate(extra, { tab: newTab() });
}

function initDropTarget() {
  const hint = $('#drop-hint');
  const hasPayload = (event) => {
    const types = [...(event.dataTransfer?.types || [])];
    return types.includes('Files') || types.includes('text/uri-list') || types.includes('text/plain') || types.includes('text/html');
  };
  let depth = 0;
  const hide = () => {
    depth = 0;
    document.body.classList.remove('drop-target');
    if (hint) hint.hidden = true;
  };
  document.addEventListener('dragenter', (event) => {
    if (!hasPayload(event)) return;
    depth += 1;
    const newTabTarget = !!event.target.closest?.('#tab-strip, .app-toolbar');
    document.body.classList.add('drop-target');
    if (hint) {
      hint.hidden = false;
      hint.textContent = newTabTarget ? 'Drop to open in a new tab' : 'Drop to open here';
      hint.dataset.mode = newTabTarget ? 'new-tab' : 'current';
    }
  });
  document.addEventListener('dragover', (event) => {
    if (!hasPayload(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (hint && !hint.hidden) {
      const newTabTarget = !!event.target.closest?.('#tab-strip, .app-toolbar');
      hint.textContent = newTabTarget ? 'Drop to open in a new tab' : 'Drop to open here';
      hint.dataset.mode = newTabTarget ? 'new-tab' : 'current';
    }
  });
  document.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) hide();
  });
  document.addEventListener('drop', (event) => {
    if (!hasPayload(event)) return;
    event.preventDefault();
    const newTabTarget = !!event.target.closest?.('#tab-strip, .app-toolbar') || hint?.dataset.mode === 'new-tab';
    const data = event.dataTransfer;
    hide();
    void handleDrop(data, { forceNewTab: newTabTarget });
  });
}

/* --------------------------------------------------------------- wiring */
strip.addEventListener('click', (event) => {
  const close = event.target.closest('[data-close]');
  if (close) {
    closeTab(close.dataset.close);
    return;
  }
  if (event.target.closest('#tab-new')) {
    newTab();
    return;
  }
  const tab = event.target.closest('[data-tab]');
  if (tab) activateTab(tab.dataset.tab);
});

strip.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const tab = event.target.closest('[data-tab]');
  if (!tab) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    activateTab(tab.dataset.tab);
    return;
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    const order = [...strip.querySelectorAll('[data-tab]')];
    const at = order.indexOf(tab);
    const next = order[(at + (event.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length];
    if (next) {
      activateTab(next.dataset.tab);
      strip.querySelector(`[data-tab="${next.dataset.tab}"]`)?.focus({ preventScroll: true });
    }
  }
});

strip.addEventListener('auxclick', (event) => {
  if (event.button !== 1) return;
  const close = event.target.closest('[data-close]');
  if (close) {
    event.preventDefault();
    closeTab(close.dataset.close);
  }
});

$('#nav-back').addEventListener('click', goBack);
$('#nav-forward').addEventListener('click', goForward);
$('#nav-reload').addEventListener('click', reload);
$('#nav-home').addEventListener('click', () => showHome());
$('#bookmark').addEventListener('click', () => void toggleBookmark());
$('#go').addEventListener('click', () => openAddressInput(address.value));
$('#library-toggle')?.addEventListener('click', () => library?.toggle('bookmarks'));

function openHomeLink(event) {
  const card = event.target.closest('[data-url]');
  if (!card) return;
  const url = card.dataset.url;
  if (event.ctrlKey || event.metaKey) newTab(url);
  else void navigate(url);
}
home.addEventListener('click', openHomeLink);
home.addEventListener('auxclick', (event) => {
  if (event.button !== 1) return;
  const card = event.target.closest('[data-url]');
  if (!card) return;
  event.preventDefault();
  newTab(card.dataset.url);
});
$('#home-add-bookmark')?.addEventListener('click', () => void library?.addBookmark());
$('#home-import-bookmarks')?.addEventListener('click', () => void library?.importBookmarks());

$('#external').addEventListener('click', async () => {
  const tab = activeTab();
  if (isLocalPageUrl(tab?.url)) {
    toast('Local pages only exist inside RadonOS', { type: 'info', iconName: 'info' });
    return;
  }
  if (!tab?.url) {
    toast('Nothing to open yet', { type: 'info' });
    return;
  }
  await browserTabs.open(tab.url);
  toast('Opened in a real browser tab', { type: 'info', iconName: 'external' });
});

$('#warning-external').addEventListener('click', async () => {
  const tab = activeTab();
  if (!tab?.url) return;
  await browserTabs.open(tab.url);
  toast('Opened in a real browser tab', { type: 'info', iconName: 'external' });
});

$('#blocked-copy').addEventListener('click', async () => {
  const url = activeTab()?.blockedUrl;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    toast('URL copied', { type: 'success', iconName: 'copy' });
  } catch {
    toast(url, { title: 'URL', iconName: 'link' });
  }
});
$('#blocked-open').addEventListener('click', async () => {
  const url = activeTab()?.blockedUrl;
  if (!url) return;
  await browserTabs.open(url);
  toast('Opened in a new tab', { type: 'info', iconName: 'external' });
});
$('#blocked-try').addEventListener('click', () => {
  const tab = activeTab();
  if (tab?.blockedUrl) void navigate(tab.blockedUrl, { push: false, force: true, tab });
});

address.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    openAddressInput(address.value);
  }
  if (event.key === 'Escape') {
    const tab = activeTab();
    address.value = tab?.url || tab?.blockedUrl || '';
    address.blur();
  }
});

window.addEventListener('online', () => setStatus('Back online'));
window.addEventListener('offline', () => setStatus('Offline — RadonOS apps still work'));

/* ------------------------------------------------------------- shortcuts */
/**
 * Browser shortcuts come from the same user-editable registry as the shell
 * (Settings → Keyboard) and all use the shared `Alt+Shift` chord:
 * `=` / `-` for a new / closed tab, `[` / `]` to step between tabs, `U` for
 * the URL bar, `R` to reload and `<` / `>` to go back and forward.
 *
 * Acting on one calls `preventDefault()`, which is how the desktop knows not
 * to close the whole window or reload the page instead.
 */
function cycleTab(step) {
  if (tabList.length < 2) return;
  const index = tabList.findIndex((tab) => tab.id === activeId);
  const next = (index + step + tabList.length) % tabList.length;
  const tab = tabList[next];
  if (tab) activateTab(tab.id);
}

function onShortcut(event) {
  const action = actionForEvent(event, 'browser.');
  if (!action) return;
  if (event.repeat || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();

  switch (action) {
    case 'browser.newTab': newTab(); break;
    case 'browser.closeTab': if (activeId) closeTab(activeId); break;
    case 'browser.tabPrev': cycleTab(-1); break;
    case 'browser.tabNext': cycleTab(1); break;
    case 'browser.address': address.focus(); address.select(); break;
    case 'browser.reload': reload(); break;
    case 'browser.back': goBack(); break;
    case 'browser.forward': goForward(); break;
    default: break;
  }
}

document.addEventListener('keydown', onShortcut);

/* ------------------------------------------------------------------ boot */
const KEY_HINTS = [
  ['browser.newTab', 'new tab'],
  ['browser.closeTab', 'close tab'],
  ['browser.tabPrev', 'previous tab'],
  ['browser.tabNext', 'next tab'],
  ['browser.address', 'address bar'],
  ['browser.reload', 'reload'],
  ['browser.back', 'back'],
  ['browser.forward', 'forward'],
];

function paintKeyHints() {
  const legend = $('#home-keys');
  if (!legend) return;
  legend.innerHTML = KEY_HINTS
    .filter(([id]) => comboFor(id))
    .map(([id, label]) => `<span>${kbdHtml(comboFor(id))} ${label}</span>`)
    .join('');
}

(async () => {
  await loadSettings();
  await initTheme();
  paintIcons();
  paintShortcutHints();
  paintKeyHints();
  library = createLibrary({
    navigate: (url) => { void navigate(url); },
    openNewTab: (url) => { newTab(url); },
  });
  initDropTarget();
  void onSettingsChange(() => {
    paintShortcutHints();
    paintKeyHints();
    drawTabs();
    renderHome();
    syncBookmarkButton();
  });

  const params = new URLSearchParams(location.search);
  const target = params.get('url');
  const filePath = params.get('path');
  const libraryTab = params.get('library');
  if (filePath) {
    const tab = newTab();
    await openPathInTab(filePath, tab);
  } else if (target) {
    const tab = createTab();
    activateTab(tab.id);
    openAddressInput(target, { tab });
  } else {
    newTab();
  }
  renderHome();
  syncBookmarkButton();
  if (libraryTab) library.open(libraryTab === 'history' ? 'history' : 'bookmarks');
})();
