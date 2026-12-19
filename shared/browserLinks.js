/**
 * Everything that turns outside text, files or links into something the
 * RadonOS Browser can open.
 *
 * Pure helpers (no DOM required for parsing): address normalization, URL
 * extraction, desktop-shortcut files (.url / .webloc), bookmark import from
 * HTML / JSON / plain text, bookmark export and local-page URLs. The Browser
 * app, command bar, start menu, Terminal, desktop drop target and the
 * extension service worker all share this one implementation.
 */

export const MAX_BOOKMARKS = 200;
export const SEARCH_URL = 'https://duckduckgo.com/?q=';
export const LOCAL_PREFIX = 'radon-local:///';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Decode the HTML/XML entities that appear in bookmark exports and .webloc. */
export function decodeEntities(value) {
  return String(value ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body.toLowerCase()] ?? match;
  });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function cleanInput(input) {
  return String(input ?? '').replace(/\u0000/g, '').trim();
}

function isIpv4(host) {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  return !!match && match.slice(1).every((part) => Number(part) <= 255);
}

function countChar(value, char) {
  let count = 0;
  for (const item of value) if (item === char) count += 1;
  return count;
}

/** Strip sentence punctuation and unmatched closing brackets from a URL token. */
export function trimUrlTail(raw) {
  let value = String(raw ?? '').trim();
  let changed = true;
  while (changed && value) {
    changed = false;
    const last = value.slice(-1);
    if ('.,;:!?\'"'.includes(last)) {
      value = value.slice(0, -1);
      changed = true;
      continue;
    }
    const pairs = { ')': '(', ']': '[', '}': '{' };
    if (pairs[last] && countChar(value, last) > countChar(value, pairs[last])) {
      value = value.slice(0, -1);
      changed = true;
    }
  }
  return value;
}

/**
 * Turn one URL-like token into a canonical http(s) URL. Returns '' when the
 * token cannot be a web address.
 */
export function normalizeUrlToken(token) {
  let value = trimUrlTail(String(token ?? '').trim().replace(/^[<("'`]+/, ''));
  if (!value) return '';
  if (/^\/\//.test(value)) value = `https:${value}`;
  const explicit = /^https?:\/\//i.test(value);
  const isLocalHost = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[[0-9a-f:]+\])(?::\d{1,5})?(?:[/?#]|$)/i.test(value);
  if (!explicit && /^[a-z][a-z0-9+.-]*:/i.test(value) && !/^www\./i.test(value) && !/^[^:]+:\d{1,5}(?:[/?#]|$)/.test(value)) {
    // A non-http(s) scheme (javascript:, chrome:, file:, mailto:, …): not a website.
    if (!isLocalHost) return '';
  }
  let candidate;
  if (explicit) candidate = value;
  else if (/^www\./i.test(value)) candidate = `https://${value}`;
  else if (isLocalHost) {
    const host = value.split(/[/?#]/)[0].replace(/:\d+$/, '');
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && !isIpv4(host)) return '';
    candidate = `http://${value}`;
  } else candidate = `https://${value}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (!url.hostname) return '';
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(url.hostname) && !isIpv4(url.hostname)) return '';
    return url.href;
  } catch {
    return '';
  }
}

export function isHttpUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Case-insensitive key for comparing bookmarks (ignores a trailing slash and hash). */
export function urlKey(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.protocol}//${url.host.toLowerCase()}${path}${url.search}`;
  } catch {
    return String(value ?? '').trim().toLowerCase();
  }
}

const URL_PATTERN = /(?:https?:\/\/|\/\/|www\.)[^\s<>"'`]+|(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[[0-9a-f:]+\])(?::\d{1,5})?(?:[/?#][^\s<>"'`]*)?|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]+)(?::\d{1,5})?(?:[/?#][^\s<>"'`]*)?/gi;

/** All web addresses found in arbitrary text, normalized and de-duplicated. */
export function extractUrls(text) {
  const raw = String(text ?? '');
  if (!raw.trim()) return [];
  const out = [];
  const seen = new Set();
  URL_PATTERN.lastIndex = 0;
  let match;
  while ((match = URL_PATTERN.exec(raw))) {
    const token = match[0];
    const before = match.index > 0 ? raw[match.index - 1] : '';
    if (token.startsWith('//') && before && /[@\w./:-]/.test(before)) continue;
    const implicit = !/^(?:https?:\/\/|\/\/|www\.)/i.test(token);
    if (implicit && before && /[@\w./:-]/.test(before)) continue;
    const url = normalizeUrlToken(token);
    if (!url) continue;
    const key = urlKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url);
  }
  return out;
}

/** True when the whole input is a web address rather than a search phrase. */
export function looksLikeAddress(input) {
  const value = cleanInput(input);
  if (!value) return false;
  if (/^https?:\/\/\S+$/i.test(value)) return true;
  if (/^\[[^\]]+\]\(\s*(?:https?:\/\/|www\.)[^)\s]+\s*\)$/i.test(value)) return true;
  if (/\s/.test(value)) return false;
  const urls = extractUrls(value);
  if (urls.length !== 1) return false;
  const unwrapped = value.replace(/^[<("'`[]+/, '').replace(/[>)"'`\]]+$/, '');
  return !!normalizeUrlToken(unwrapped);
}

export function searchUrl(query) {
  return `${SEARCH_URL}${encodeURIComponent(cleanInput(query).replace(/\s+/g, ' '))}`;
}

/**
 * Parse what someone typed, pasted or dropped into one or more addresses.
 * Plain prose becomes a web search; URLs (including bare domains, localhost
 * and IP addresses) open directly.
 */
export function addressesFromInput(input) {
  const value = cleanInput(input);
  if (!value) return [];
  const urls = extractUrls(value);
  if (!urls.length) return [searchUrl(value)];
  if (/\s/.test(value) && urls.length === 1 && !/(?:https?:\/\/|www\.)/i.test(value)) {
    // A sentence that merely mentions a domain stays a search.
    return [searchUrl(value)];
  }
  return urls;
}

export function normalizeAddress(input) {
  return addressesFromInput(input)[0] || null;
}

/** Host without `www.` — the fallback title for a bookmark without one. */
export function hostLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '') || String(url ?? '');
  } catch {
    return String(url ?? '');
  }
}

export function titleFromUrl(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, '');
    const segment = parsed.pathname.split('/').filter(Boolean).pop();
    if (segment) {
      let label = segment;
      try { label = decodeURIComponent(segment); } catch { /* keep raw segment */ }
      label = label.replace(/\.[a-z0-9]{1,6}$/i, '').replace(/[-_+]+/g, ' ').trim();
      if (label) return label.slice(0, 60);
    }
    return host || url;
  } catch {
    return String(url ?? '');
  }
}

/* ------------------------------------------------------------ local pages */

export function localPageUrl(name) {
  return `${LOCAL_PREFIX}${encodeURIComponent(String(name || 'page.html'))}`;
}

export function isLocalPageUrl(value) {
  return typeof value === 'string' && value.startsWith(LOCAL_PREFIX);
}

export function localPageName(value) {
  if (!isLocalPageUrl(value)) return '';
  try {
    return decodeURIComponent(value.slice(LOCAL_PREFIX.length));
  } catch {
    return value.slice(LOCAL_PREFIX.length);
  }
}

/* ------------------------------------------------------- shortcut files */

/**
 * Read a website address out of a `.url` / `.webloc` / `.desktop` shortcut
 * file, or from a plain text file that holds one URL.
 */
export function parseShortcutFile(name, text) {
  const content = String(text ?? '');
  const lower = String(name ?? '').toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
  let raw = '';
  if (ext === '.webloc' || /<key>\s*URL\s*<\/key>/i.test(content)) {
    const match = content.match(/<key>\s*URL\s*<\/key>\s*<string>([\s\S]*?)<\/string>/i);
    if (match) raw = decodeEntities(match[1].trim());
  }
  if (!raw && /^\s*URL\s*=/im.test(content)) {
    const match = content.match(/^\s*URL\s*=\s*(.+?)\s*$/im);
    if (match) raw = match[1].trim().replace(/^["']|["']$/g, '');
  }
  if (!raw && (ext === '.url' || ext === '.webloc' || ext === '.txt')) {
    const direct = content.trim();
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(direct)) raw = direct;
  }
  if (!raw) return '';
  return extractUrls(raw)[0] || '';
}

/* ------------------------------------------------------------ bookmarks */

function makeBookmark(raw, seen, out) {
  if (!raw || typeof raw !== 'object') return;
  const rawUrl = decodeEntities(String(raw.url ?? raw.href ?? raw.link ?? '').trim());
  if (!rawUrl) return;
  // A stored bookmark must be http(s); bare domains are completed with https.
  const explicitScheme = /^[a-z][a-z0-9+.-]*:/i.test(rawUrl);
  if (explicitScheme && !/^https?:\/\//i.test(rawUrl)) return;
  const url = normalizeUrlToken(rawUrl);
  if (!url || !isHttpUrl(url)) return;
  const key = urlKey(url);
  if (seen.has(key)) return;
  seen.add(key);
  const title = decodeEntities(String(raw.title ?? raw.name ?? raw.label ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ').trim().slice(0, 80) || hostLabel(url);
  out.push({ title, url });
}

/**
 * Turn a browser bookmark export (Netscape bookmark HTML, or any HTML page
 * with links) into `{ title, url }` entries.
 */
export function parseBookmarkHtml(html) {
  const source = String(html ?? '');
  const out = [];
  const seen = new Set();
  if (!source.trim()) return out;
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(source, 'text/html');
      doc.querySelectorAll('a[href]').forEach((anchor) => {
        makeBookmark({ url: anchor.getAttribute('href'), title: anchor.textContent }, seen, out);
      });
      if (out.length) return out;
    } catch { /* fall through to the regex reader */ }
  }
  const anchor = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = anchor.exec(source))) {
    const href = match[1] ?? match[2] ?? match[3] ?? '';
    if (/^(?:javascript|place|data):/i.test(href.trim())) continue;
    makeBookmark({ url: href, title: match[4] }, seen, out);
  }
  return out;
}

/** Turn RadonOS bookmark JSON (or an array of URLs/objects) into entries. */
export function parseBookmarkJson(text) {
  let data;
  try {
    data = JSON.parse(String(text ?? ''));
  } catch {
    return [];
  }
  const list = Array.isArray(data)
    ? data
    : (Array.isArray(data?.bookmarks) ? data.bookmarks
      : (Array.isArray(data?.items) ? data.items : (Array.isArray(data?.links) ? data.links : [])));
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item === 'string') makeBookmark({ url: item }, seen, out);
    else makeBookmark(item, seen, out);
  }
  return out;
}

/** Parse pasted links: one per line, markdown links, `Title | URL`, or a file dump. */
export function parseBookmarkText(text) {
  const source = String(text ?? '');
  if (!source.trim()) return [];
  if (/<a\b/i.test(source) || /NETSCAPE-Bookmark-file/i.test(source)) {
    const fromHtml = parseBookmarkHtml(source);
    if (fromHtml.length) return fromHtml;
  }
  const trimmed = source.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const fromJson = parseBookmarkJson(trimmed);
    if (fromJson.length) return fromJson;
  }
  const out = [];
  const seen = new Set();
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*]\s+/, '');
    if (!line) continue;
    const markdown = line.match(/^\[([^\]]+)\]\(\s*([^)\s]+)\s*\)/);
    if (markdown) {
      makeBookmark({ url: markdown[2], title: markdown[1] }, seen, out);
      continue;
    }
    const parts = line.includes('\t') ? line.split('\t') : line.split('|');
    if (parts.length > 1) {
      const urlPart = parts.find((part) => extractUrls(part).length);
      if (urlPart) {
        const others = parts.filter((part) => part !== urlPart).join(' ').replace(/[-–—:]+$/g, '').trim();
        makeBookmark({ url: extractUrls(urlPart)[0], title: others }, seen, out);
        continue;
      }
    }
    const tokens = line.split(/\s+/);
    const urlIndex = tokens.findIndex((token) => extractUrls(token).length);
    if (urlIndex < 0) continue;
    const title = tokens.filter((_, index) => index !== urlIndex).join(' ')
      .replace(/^[\s\-–—:|]+|[\s\-–—:|]+$/g, '').trim();
    makeBookmark({ url: extractUrls(tokens[urlIndex])[0], title }, seen, out);
  }
  return out;
}

/** Pick a parser from the file name, with content sniffing as a fallback. */
export function parseBookmarkFile(name, text) {
  const content = String(text ?? '');
  const lower = String(name ?? '').toLowerCase();
  const trimmed = content.trim();
  if (lower.endsWith('.json')) return parseBookmarkJson(content);
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return parseBookmarkHtml(content);
  if (/NETSCAPE-Bookmark-file|<a\b/i.test(content)) return parseBookmarkHtml(content);
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const fromJson = parseBookmarkJson(trimmed);
    if (fromJson.length) return fromJson;
  }
  return parseBookmarkText(content);
}

function newBookmarkId() {
  try {
    return globalThis.crypto?.randomUUID?.() || `bm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  } catch {
    return `bm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

/**
 * Merge imported bookmarks into the existing list without duplicates and up
 * to the bookmark limit. Existing entries keep their ids and order.
 */
export function mergeBookmarks(existing, incoming, { limit = MAX_BOOKMARKS } = {}) {
  const result = [];
  const seen = new Set();
  const clean = (item) => {
    if (!item || typeof item !== 'object') return null;
    const rawUrl = String(item.url ?? '').trim();
    if (!rawUrl) return null;
    const explicitScheme = /^[a-z][a-z0-9+.-]*:/i.test(rawUrl);
    if (explicitScheme && !/^https?:\/\//i.test(rawUrl)) return null;
    const url = normalizeUrlToken(rawUrl);
    if (!url || !isHttpUrl(url)) return null;
    const key = urlKey(url);
    const title = decodeEntities(String(item.title ?? '').replace(/<[^>]*>/g, ' '))
      .replace(/\s+/g, ' ').trim().slice(0, 80) || hostLabel(url);
    return { key, value: { id: String(item.id || newBookmarkId()), title, url } };
  };
  for (const item of Array.isArray(existing) ? existing : []) {
    const entry = clean(item);
    if (!entry || seen.has(entry.key) || result.length >= limit) continue;
    seen.add(entry.key);
    result.push({ ...entry.value, id: String(item.id || entry.value.id), url: String(item.url) });
  }
  let added = 0;
  let skipped = 0;
  for (const item of Array.isArray(incoming) ? incoming : []) {
    const entry = clean(item);
    if (!entry || seen.has(entry.key) || result.length >= limit) {
      skipped += 1;
      continue;
    }
    seen.add(entry.key);
    result.push(entry.value);
    added += 1;
  }
  return { bookmarks: result, added, skipped };
}

/** A bookmarks file Chrome, Firefox or Edge can import. */
export function exportBookmarksHtml(bookmarks) {
  const stamp = Math.floor(Date.now() / 1000);
  const rows = (Array.isArray(bookmarks) ? bookmarks : [])
    .filter((bookmark) => isHttpUrl(bookmark?.url))
    .map((bookmark) => `        <DT><A HREF="${escapeHtml(bookmark.url)}" ADD_DATE="${stamp}">${escapeHtml(bookmark.title || titleFromUrl(bookmark.url))}</A>`)
    .join('\n');
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file. It will be read and overwritten. -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
${rows}
</DL><p>
`;
}

export function exportBookmarksJson(bookmarks) {
  return `${JSON.stringify({
    app: 'RadonOS',
    kind: 'bookmarks',
    version: 1,
    exportedAt: new Date().toISOString(),
    bookmarks: (Array.isArray(bookmarks) ? bookmarks : [])
      .filter((bookmark) => isHttpUrl(bookmark?.url))
      .map((bookmark) => ({ title: bookmark.title || titleFromUrl(bookmark.url), url: bookmark.url })),
  }, null, 2)}\n`;
}
