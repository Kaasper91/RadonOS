/**
 * RadonOS Browser proxy worker.
 *
 *   GET/HEAD/POST/... https://<worker>/p/<target address>
 *   GET/HEAD/POST/... https://<worker>/?url=<encoded target address>   (older form)
 *
 * The Browser app loads every website through this worker instead of putting
 * the site's own address in the frame. The target address sits in the path so
 * scripts that resolve URLs against their own location (webpack chunks, ES
 * module imports, relative images) stay inside the proxy on their own. The
 * worker fetches the page server side, drops the headers that stop a page
 * from being framed (`X-Frame-Options`, CSP `frame-ancestors`, COOP/COEP/…),
 * rewrites URLs in the markup, CSS and redirects, and injects a small script
 * that keeps in-page navigation in step with the Browser's address bar and
 * history.
 *
 * It uses only the standard fetch API, so the same module runs on Cloudflare
 * Workers and in plain Node (tools/proxy-test.mjs, tools/proxy-dev.mjs).
 */

const STRIP_RESPONSE_HEADERS = [
  'x-frame-options', 'frame-options',
  'content-security-policy', 'content-security-policy-report-only',
  'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy',
  'strict-transport-security', 'permissions-policy', 'report-to', 'nel',
  'set-cookie', 'set-cookie2', 'public-key-pins', 'expect-ct', 'clear-site-data',
  'content-length', 'content-encoding', 'transfer-encoding', 'connection', 'keep-alive', 'alt-svc',
];

const FORWARD_REQUEST_HEADERS = [
  'accept', 'accept-language', 'content-type', 'range', 'if-none-match', 'if-modified-since',
  'cache-control', 'pragma', 'x-requested-with', 'user-agent',
];

const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const URL_ATTRS = new Set([
  'href', 'src', 'action', 'poster', 'formaction', 'cite', 'background', 'longdesc', 'manifest',
  'data-src', 'data-href', 'data-original', 'data-lazy-src', 'data-url', 'data-poster',
  'data-background', 'data-video', 'data-image', 'data-thumb', 'data-cover', 'data-srcset',
  'srcset', 'imagesrcset', 'archive', 'icon', 'style',
]);

const DOCUMENT_DESTS = new Set(['', 'document', 'iframe', 'frame', 'embed', 'object', 'fencedframe']);

/* ----------------------------------------------------------------- cookies */
/**
 * Every site shares the proxy origin, so cookies are kept apart per target
 * host: the browser stores `r<hash>_<name>` and the worker puts the original
 * name back when it talks to that host. `Partitioned` keeps the session alive
 * inside the RadonOS frame even where the browser blocks third-party cookies.
 */
function hostHash(host) {
  let hash = 5381;
  for (let index = 0; index < host.length; index += 1) {
    hash = ((hash * 33) ^ host.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

function forwardCookies(header, host) {
  if (!header) return '';
  const prefix = `r${hostHash(host)}_`;
  return header.split(';').map((part) => part.trim()).filter((part) => part.startsWith(prefix))
    .map((part) => part.slice(prefix.length)).join('; ');
}

function rewriteSetCookies(lines, host) {
  const prefix = `r${hostHash(host)}_`;
  const out = [];
  for (const line of lines) {
    const parts = String(line || '').split(';');
    const first = parts.shift() || '';
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    const attrs = parts.map((part) => part.trim())
      .filter((part) => part && !/^domain=/i.test(part) && !/^samesite=/i.test(part) && !/^partitioned$/i.test(part));
    if (!attrs.some((part) => /^path=/i.test(part))) attrs.push('Path=/');
    out.push([`${prefix}${name}=${value}`, ...attrs, 'SameSite=None', 'Secure', 'Partitioned'].join('; '));
  }
  return out;
}

/* ------------------------------------------------------------------ helpers */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function scriptJson(value) {
  return JSON.stringify(value ?? '').replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function proxyOriginOf(requestUrl) {
  return requestUrl.origin;
}

function trimOrigin(origin) {
  return String(origin || '').replace(/\/+$/, '');
}

/** Turn a URL found in a page into its proxied form. Non-http(s) URLs stay as they are. */
export function mapUrl(raw, pageUrl, proxyOrigin) {
  const value = String(raw ?? '').trim();
  if (!value) return raw;
  if (/^(?:#|javascript:|mailto:|tel:|sms:|data:|blob:|about:|file:|chrome:|intent:)/i.test(value)) return raw;
  if (value.startsWith(`${proxyOrigin}/p/`)) return raw;
  if (value.startsWith(`${proxyOrigin}/?url=`)) return raw;
  let resolved;
  try {
    resolved = new URL(value.replace(/&amp;/g, '&'), pageUrl);
  } catch {
    return raw;
  }
  if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return raw;
  if (resolved.origin === proxyOrigin && (resolved.pathname.startsWith('/p/') || resolved.searchParams.get('url'))) return raw;
  return `${proxyOrigin}/p/${resolved.href}`;
}

function rewriteSrcset(value, pageUrl, proxyOrigin) {
  return value.split(',').map((part) => {
    const trimmed = part.trim();
    if (!trimmed) return part;
    const match = trimmed.match(/^(\S+)(\s+.*)?$/);
    const lead = (part.match(/^\s*/) || [''])[0];
    return `${lead}${mapUrl(match[1], pageUrl, proxyOrigin)}${match[2] || ''}`;
  }).join(',');
}

export function rewriteCss(css, pageUrl, proxyOrigin) {
  return css
    .replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/gi, (match, dq, sq, bare) => {
      const value = dq ?? sq ?? bare ?? '';
      const mapped = mapUrl(value, pageUrl, proxyOrigin);
      if (mapped === value) return match;
      return `url("${mapped}")`;
    })
    .replace(/@import\s+(?:"([^"]+)"|'([^']+)')/gi, (match, dq, sq) => {
      const value = dq ?? sq ?? '';
      const mapped = mapUrl(value, pageUrl, proxyOrigin);
      if (mapped === value) return match;
      return `@import "${mapped}"`;
    });
}

function rewriteTag(tagName, attrs, pageUrl, proxyOrigin) {
  return attrs.replace(
    /(\s)([a-zA-Z_:][-a-zA-Z0-9_:.]*)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g,
    (match, space, name, eq, dq, sq, bare) => {
      const lower = name.toLowerCase();
      if (!URL_ATTRS.has(lower)) return match;
      const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '"';
      const value = dq !== undefined ? dq : sq !== undefined ? sq : bare;
      let next;
      if (lower === 'srcset' || lower === 'imagesrcset' || lower === 'data-srcset') {
        next = rewriteSrcset(value, pageUrl, proxyOrigin);
      } else if (lower === 'style') {
        next = rewriteCss(value, pageUrl, proxyOrigin);
      } else if (lower === 'archive') {
        next = value.split(/\s+/).map((part) => mapUrl(part, pageUrl, proxyOrigin)).join(' ');
      } else {
        next = mapUrl(value, pageUrl, proxyOrigin);
      }
      if (next === value) return match;
      return `${space}${name}${eq}${quote}${next}${quote}`;
    },
  );
}

function rewriteMetaRefresh(html, pageUrl, proxyOrigin) {
  return html.replace(/<meta\b[^>]*http-equiv\s*=\s*(?:"refresh"|'refresh'|refresh)[^>]*>/gi, (tag) => tag.replace(
    /(content\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i,
    (match, pre, dq, sq, bare) => {
      const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '"';
      const content = dq ?? sq ?? bare ?? '';
      const parts = content.match(/^(\s*[\d.]+\s*;\s*url\s*=\s*)(['"]?)(.*?)\2\s*$/i);
      if (!parts) return match;
      const mapped = mapUrl(parts[3], pageUrl, proxyOrigin);
      if (mapped === parts[3]) return match;
      return `${pre}${quote}${parts[1]}${mapped}${quote}`;
    },
  ));
}

export function rewriteHtml(html, pageUrl, proxyOrigin) {
  const origin = trimOrigin(proxyOrigin);
  let out = String(html);
  // A page CSP inside the frame would block our injected helper and every
  // proxied subresource; the frame policy is already handled server side.
  out = out.replace(
    /<meta\b[^>]*http-equiv\s*=\s*(?:"content-security-policy(?:-report-only)?"|'content-security-policy(?:-report-only)?'|content-security-policy(?:-report-only)?)[^>]*>/gi,
    '',
  );
  out = rewriteMetaRefresh(out, pageUrl, origin);
  out = out.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (match, open, css, close) => (
    `${open}${rewriteCss(css, pageUrl, origin)}${close}`
  ));
  out = out.replace(
    /<([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g,
    (match, tagName, attrs) => `<${tagName}${rewriteTag(tagName, attrs, pageUrl, origin)}>`,
  );
  return injectShim(out, pageUrl, origin);
}

/* ------------------------------------------------------------------- shim */

export function shimSource(proxyOrigin, realUrl) {
  return `(function () {
  var P = ${scriptJson(trimOrigin(proxyOrigin))};
  var REAL = ${scriptJson(realUrl)};
  var PREFIX = P + '/p/';
  var QUERY_PREFIX = P + '/?url=';
  function absolute(u) { try { return new URL(u, REAL).href; } catch (e) { return u; } }
  function isHttp(u) { return typeof u === 'string' && /^https?:\\/\\//i.test(u); }
  function proxied(u) { return PREFIX + u; }
  function unwrap(u) {
    if (typeof u !== 'string') return u;
    if (u.indexOf(PREFIX) === 0) return u.slice(PREFIX.length);
    if (u.indexOf(QUERY_PREFIX) === 0) {
      try { return decodeURIComponent(u.slice(QUERY_PREFIX.length).split('&')[0]); } catch (e) { return u; }
    }
    return u;
  }
  function route(u) {
    if (typeof u !== 'string' || !u) return u;
    if (/^(?:data|blob|javascript|about|mailto|tel|sms):/i.test(u)) return u;
    if (u.charAt(0) === '#') return u;
    var abs = absolute(unwrap(u));
    if (!isHttp(abs)) return u;
    if (abs.indexOf(P + '/') === 0) return u;
    return proxied(abs);
  }
  function send(type, extra) {
    var data = { __radon: type };
    if (extra) for (var k in extra) data[k] = extra[k];
    try { if (window.parent && window.parent !== window) window.parent.postMessage(data, '*'); } catch (e) {}
  }
  window.__radonAck = false;
  window.addEventListener('message', function (e) {
    if (e.data && e.data.__radon === 'ack') window.__radonAck = true;
  });
  function realLocation() {
    try {
      var href = location.href;
      if (href.indexOf(PREFIX) === 0 || href.indexOf(QUERY_PREFIX) === 0) return unwrap(href);
      return REAL;
    } catch (e) { return REAL; }
  }
  function go(url, target) {
    window.__radonAck = false;
    send('navigate', { url: url, target: target || '_self' });
    setTimeout(function () {
      if (!window.__radonAck && target !== '_blank') location.href = proxied(url);
    }, 220);
  }

  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      try {
        if (typeof input === 'string') {
          var routed = route(input);
          if (routed !== input) input = routed;
        } else if (input && typeof input.url === 'string' && input.url.indexOf(P + '/') !== 0 && isHttp(input.url)) {
          input = new Request(proxied(input.url), input);
        }
      } catch (e) {}
      return origFetch.call(this, input, init);
    };
  }
  var origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function () {
    var args = [].slice.call(arguments);
    if (args.length > 1 && typeof args[1] === 'string') args[1] = route(args[1]);
    return origOpen.apply(this, args);
  };
  ['pushState', 'replaceState'].forEach(function (name) {
    var orig = history[name];
    if (!orig) return;
    history[name] = function (state, title, url) {
      var args = [].slice.call(arguments);
      if (url != null && url !== '') {
        var raw = String(url);
        var mountPath = '';
        var proxyHost = '';
        try { proxyHost = new URL(P).origin; mountPath = new URL(P).pathname.replace(/\\/+$/, ''); } catch (e) {}
        var pathPrefix = mountPath + '/p/';
        var target = '';
        if (raw.indexOf(pathPrefix) === 0) target = raw.slice(pathPrefix.length);
        else if (raw.indexOf(PREFIX) === 0) target = raw.slice(PREFIX.length);
        else {
          var abs = raw;
          try { abs = new URL(raw, REAL).href; } catch (e) { abs = raw; }
          if (isHttp(abs)) {
            try {
              if (proxyHost && new URL(abs).origin === proxyHost) target = REAL;
              else target = abs;
            } catch (e) { target = ''; }
          }
        }
        if (isHttp(target)) {
          args[2] = proxied(target);
          send('push', { url: target, replace: name === 'replaceState' });
        }
      }
      return orig.apply(this, args);
    };
  });
  var origWindowOpen = window.open;
  window.open = function (url) {
    if (typeof url === 'string') {
      var abs = absolute(unwrap(url));
      if (isHttp(abs)) { send('navigate', { url: abs, target: '_blank' }); return null; }
    }
    return origWindowOpen.apply(window, arguments);
  };
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var el = e.target;
    var a = el && el.closest ? el.closest('a[href]') : null;
    if (!a) return;
    var raw = a.getAttribute('href');
    if (!raw || raw.charAt(0) === '#') return;
    if (/^(?:javascript|mailto|tel|sms|data|blob):/i.test(raw)) return;
    var target = a.getAttribute('target') || '_self';
    if (target && target !== '_self' && target !== '_top' && target !== '_parent' && target !== '_blank') return;
    var abs = absolute(unwrap(raw));
    if (!isHttp(abs)) return;
    e.preventDefault();
    e.stopPropagation();
    if (target === '_blank') send('navigate', { url: abs, target: '_blank' });
    else go(abs, '_self');
  }, true);
  document.addEventListener('submit', function (e) {
    if (e.defaultPrevented) return;
    var form = e.target;
    if (!form || !form.tagName || form.tagName.toLowerCase() !== 'form') return;
    var method = String(form.getAttribute('method') || 'get').toLowerCase();
    if (method !== 'get') return;
    try {
      var action = form.getAttribute('action') || REAL;
      var abs = absolute(unwrap(action));
      if (!isHttp(abs)) return;
      var url = new URL(abs);
      url.search = '';
      var data = new FormData(form);
      data.forEach(function (value, key) { if (typeof value === 'string') url.searchParams.append(key, value); });
      e.preventDefault();
      go(url.href, '_self');
    } catch (err) {}
  }, true);
  function ready() {
    send('ready', { url: realLocation(), title: document.title || '' });
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(ready, 0);
  else document.addEventListener('DOMContentLoaded', ready);
  window.addEventListener('load', ready);
  setTimeout(ready, 1500);
  setTimeout(ready, 4000);
})();`;
}

function injectShim(html, pageUrl, proxyOrigin) {
  const tag = `<script data-radon-proxy>${shimSource(proxyOrigin, pageUrl)}</script>`;
  const charset = /<meta\b[^>]*charset[^>]*>/i.exec(html);
  if (charset) {
    const at = charset.index + charset[0].length;
    return `${html.slice(0, at)}${tag}${html.slice(at)}`;
  }
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return `${html.slice(0, at)}${tag}${html.slice(at)}`;
  }
  const htmlTag = /<html\b[^>]*>/i.exec(html);
  if (htmlTag) {
    const at = htmlTag.index + htmlTag[0].length;
    return `${html.slice(0, at)}${tag}${html.slice(at)}`;
  }
  return `${tag}${html}`;
}

/* -------------------------------------------------------------- responses */

const ERROR_PAGE_STYLE = 'html,body{margin:0;height:100%}body{display:grid;place-items:center;'
  + 'background:#111114;color:#ececef;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;'
  + 'padding:24px;text-align:center}div{max-width:30em}p{color:#a1a1aa;font-size:14px;margin:8px 0 0}';

export function errorPage({ status = 502, title, message, url }) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<title>${escapeHtml(title)}</title><style>${ERROR_PAGE_STYLE}</style></head>`
    + `<body data-radon-error="${Number(status) || 502}"><div><h1 style="font-size:17px;font-weight:600;margin:0">${escapeHtml(title)}</h1>`
    + `<p>${escapeHtml(message)}</p></div>`
    + `<script>try{parent.postMessage({__radon:'error',status:${Number(status) || 502},message:${scriptJson(message)},url:${scriptJson(url)}},'*')}catch(e){}</script>`
    + '</body></html>';
}

const LANDING_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>RadonOS Browser proxy</title>'
  + `<style>${ERROR_PAGE_STYLE}</style></head><body><div><h1 style="font-size:17px;font-weight:600;margin:0">RadonOS Browser proxy</h1>`
  + '<p>This worker loads websites for the RadonOS Browser. Open a site from the Browser app, not from this address.</p></div></body></html>';

function baseHeaders(extra = {}) {
  return {
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
    ...extra,
  };
}

function errorResponse(status, title, message, target, dest) {
  if (DOCUMENT_DESTS.has(dest)) {
    return new Response(errorPage({ status, title, message, url: target }), {
      status,
      headers: baseHeaders({ 'content-type': 'text/html; charset=utf-8' }),
    });
  }
  return new Response(`${title}: ${message}\n`, {
    status,
    headers: baseHeaders({ 'content-type': 'text/plain; charset=utf-8' }),
  });
}

/* ------------------------------------------------------------------ worker */

export async function handleRequest(request, options = {}) {
  const requestUrl = new URL(request.url);
  const proxyOrigin = trimOrigin(options.proxyOrigin || proxyOriginOf(requestUrl));
  const mount = options.mountPath || '';
  const dest = (request.headers.get('sec-fetch-dest') || '').toLowerCase();

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: baseHeaders({
        'access-control-allow-methods': 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS',
        'access-control-allow-headers': '*',
      }),
    });
  }

  // Path form (/p/https://site/path?q=1) first: a site's own ?url= query must not shadow it.
  const pathPrefix = `${mount}/p/`;
  let rawTarget;
  if (requestUrl.pathname.startsWith(pathPrefix)) {
    rawTarget = requestUrl.pathname.slice(pathPrefix.length) + requestUrl.search;
    if (/^https?%3a/i.test(rawTarget)) {
      try { rawTarget = decodeURIComponent(rawTarget); } catch { /* keep as read */ }
    }
  } else {
    rawTarget = requestUrl.searchParams.get('url') || '';
  }
  // A relative fetch from a web worker or a saved fetch reference resolves
  // against the proxy root instead of the page. The referer still names the
  // proxied page, so rebuild the real address from it.
  if (!rawTarget && (dest === '' || dest === 'empty')) {
    const referer = request.headers.get('referer') || '';
    const marker = `${proxyOrigin}/p/`;
    const at = referer.indexOf(marker);
    if (at >= 0) {
      let refTarget = referer.slice(at + marker.length).split('#')[0];
      try { refTarget = decodeURIComponent(refTarget); } catch { /* keep as read */ }
      try {
        rawTarget = new URL(`${requestUrl.pathname}${requestUrl.search}`, new URL(refTarget).origin).href;
      } catch { /* not a usable referer */ }
    }
  }
  if (!rawTarget) {
    if (request.method === 'GET' || request.method === 'HEAD') {
      return new Response(LANDING_PAGE, {
        status: 200,
        headers: baseHeaders({ 'content-type': 'text/html; charset=utf-8' }),
      });
    }
    return errorResponse(400, 'Nothing to load', 'Add ?url= with the site address.', '', dest);
  }

  let targetUrl;
  try {
    targetUrl = new URL(rawTarget);
  } catch {
    return errorResponse(400, 'That is not a valid address', 'The Browser could not read this address.', rawTarget, dest);
  }
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    return errorResponse(400, 'This address cannot open in the Browser', 'Only http and https sites can load.', targetUrl.href, dest);
  }

  const method = request.method.toUpperCase();
  const headers = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has('user-agent')) headers.set('user-agent', DEFAULT_USER_AGENT);
  // Let the upstream site see a same-site referer instead of the proxy or the desktop.
  const requestReferer = request.headers.get('referer');
  if (requestReferer) {
    try {
      const inner = new URL(requestReferer).searchParams.get('url');
      if (inner) headers.set('referer', inner);
    } catch { /* keep no referer */ }
  }
  // Only send Origin on writes: some sites (Photopea) reject a GET that carries one.
  if (method !== 'GET' && method !== 'HEAD') headers.set('origin', targetUrl.origin);
  else headers.delete('origin');
  const siteCookies = forwardCookies(request.headers.get('cookie'), targetUrl.hostname);
  if (siteCookies) headers.set('cookie', siteCookies);
  else headers.delete('cookie');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  let upstream;
  try {
    const init = { method, headers, redirect: 'manual', signal: controller.signal };
    if (method !== 'GET' && method !== 'HEAD') init.body = await request.arrayBuffer();
    upstream = await fetch(targetUrl.href, init);
  } catch (error) {
    clearTimeout(timer);
    const timedOut = error?.name === 'AbortError';
    return errorResponse(
      timedOut ? 504 : 502,
      timedOut ? 'This site took too long' : 'This site could not be reached',
      timedOut
        ? 'The site did not answer in time. Try again, or open it in a new tab.'
        : 'The site did not answer. Try again, or open it in a new tab.',
      targetUrl.href,
      dest,
    );
  }
  clearTimeout(timer);

  // Redirects stay inside the proxy so the frame never leaves it.
  if (upstream.status >= 300 && upstream.status < 400) {
    const location = upstream.headers.get('location');
    if (location) {
      let resolved;
      try {
        resolved = new URL(location, targetUrl);
      } catch {
        resolved = null;
      }
      if (resolved && (resolved.protocol === 'http:' || resolved.protocol === 'https:')) {
        return new Response(null, {
          status: upstream.status,
          headers: baseHeaders({ location: `${proxyOrigin}/p/${resolved.href}` }),
        });
      }
      return new Response(null, {
        status: upstream.status,
        headers: baseHeaders({ location }),
      });
    }
  }

  const contentType = upstream.headers.get('content-type') || '';
  const isHtml = /text\/html|application\/xhtml\+xml/i.test(contentType);
  const isCss = /text\/css/i.test(contentType);
  const isDocument = DOCUMENT_DESTS.has(dest);

  // Hard walls from the site or its bot protection become a clean RadonOS error
  // page, which asks the Browser to show its "open in new tab" notice.
  if (isDocument && isHtml && [403, 429, 502, 503, 504].includes(upstream.status)) {
    return errorResponse(
      upstream.status,
      'This site refused to load here',
      `The site answered with HTTP ${upstream.status}. It may block proxies or need a sign-in. Open it in a new tab instead.`,
      targetUrl.href,
      dest,
    );
  }

  const responseHeaders = new Headers();
  responseHeaders.set('access-control-allow-origin', '*');
  responseHeaders.set('cache-control', 'no-store');
  for (const [name, value] of upstream.headers) {
    const lower = name.toLowerCase();
    if (STRIP_RESPONSE_HEADERS.includes(lower)) continue;
    if (lower === 'content-type') continue;
    responseHeaders.set(name, value);
  }
  const rawSetCookies = typeof upstream.headers.getSetCookie === 'function'
    ? upstream.headers.getSetCookie()
    : (upstream.headers.get('set-cookie') ? [upstream.headers.get('set-cookie')] : []);
  for (const cookie of rewriteSetCookies(rawSetCookies, targetUrl.hostname)) {
    responseHeaders.append('set-cookie', cookie);
  }

  // 204/205/304 carry no body, and the Response constructor rejects one.
  if (method === 'HEAD' || upstream.status === 204 || upstream.status === 205 || upstream.status === 304) {
    if (contentType) responseHeaders.set('content-type', contentType);
    if (upstream.status === 304) responseHeaders.delete('content-length');
    return new Response(null, { status: upstream.status, headers: responseHeaders });
  }

  const absolutePageUrl = upstream.url && upstream.url !== targetUrl.href ? upstream.url : targetUrl.href;

  if (isHtml && isDocument) {
    const html = await upstream.text();
    const body = rewriteHtml(html, absolutePageUrl, proxyOrigin);
    responseHeaders.set('content-type', 'text/html; charset=utf-8');
    return new Response(body, { status: upstream.status, headers: responseHeaders });
  }
  if (isCss) {
    const css = await upstream.text();
    responseHeaders.set('content-type', 'text/css; charset=utf-8');
    return new Response(rewriteCss(css, absolutePageUrl, proxyOrigin), {
      status: upstream.status,
      headers: responseHeaders,
    });
  }
  if (contentType) responseHeaders.set('content-type', contentType);
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export default {
  async fetch(request) {
    return handleRequest(request);
  },
};
