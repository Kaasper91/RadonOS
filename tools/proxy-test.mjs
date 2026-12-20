/**
 * RadonOS Browser proxy worker test.
 *
 *   node tools/proxy-test.mjs            # rewrite checks + live sites
 *   node tools/proxy-test.mjs --offline  # rewrite checks only
 *
 * The same worker module that deploys to Cloudflare runs here in Node, so the
 * rewrite rules and the live fetch path are exercised against real sites.
 */
import {
  mapUrl, rewriteCss, rewriteHtml, shimSource, errorPage, handleRequest, default as worker,
} from '../worker/index.js';

const OFFLINE = process.argv.includes('--offline');
const ORIGIN = 'https://radon-proxy.kaasper.workers.dev';
const P = (url) => `${ORIGIN}/p/${url}`;
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

/* ----------------------------------------------------------- rewrite rules */
check('relative link is resolved and proxied',
  mapUrl('/wiki/Radon', 'https://en.wikipedia.org/wiki/Main', ORIGIN) === P('https://en.wikipedia.org/wiki/Radon'));
check('protocol-relative link is proxied',
  mapUrl('//upload.wikimedia.org/a.png', 'https://en.wikipedia.org/wiki/Main', ORIGIN) === P('https://upload.wikimedia.org/a.png'));
check('fragments, mail and javascript stay untouched',
  mapUrl('#top', 'https://example.com/', ORIGIN) === '#top'
  && mapUrl('mailto:a@b.c', 'https://example.com/', ORIGIN) === 'mailto:a@b.c'
  && mapUrl('javascript:void(0)', 'https://example.com/', ORIGIN) === 'javascript:void(0)');
check('already proxied link is not double-proxied',
  mapUrl(P('https://example.com/'), 'https://example.com/', ORIGIN) === P('https://example.com/'));
check('entities in query strings survive the rewrite',
  mapUrl('/search?a=1&amp;b=2', 'https://example.com/', ORIGIN) === P('https://example.com/search?a=1&b=2'));

const page = `<!doctype html><html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'">
<link rel="stylesheet" href="/style.css">
<style>body{background:url('/bg.png')}</style>
</head><body>
<img srcset="/a.png 1x, /b.png 2x" src="/c.png">
<a href="/next" target="_blank">Next</a>
<form action="/search" method="get"><input name="q"></form>
<meta http-equiv="refresh" content="3; url=/moved">
<script src="https://cdn.example.com/app.js"></script>
</body></html>`;
const rewritten = rewriteHtml(page, 'https://example.com/dir/page', ORIGIN);
check('frame-blocking CSP meta is removed', !/frame-ancestors/i.test(rewritten));
check('charset stays before the injected helper',
  rewritten.indexOf('charset') < rewritten.indexOf('data-radon-proxy'));
check('helper script is injected once', (rewritten.match(/data-radon-proxy/g) || []).length === 1);
check('links are proxied', rewritten.includes(`href="${P('https://example.com/next')}"`));
check('form actions are proxied', rewritten.includes(`action="${P('https://example.com/search')}"`));
check('stylesheets and scripts are proxied',
  rewritten.includes(P('https://example.com/style.css'))
  && rewritten.includes(P('https://cdn.example.com/app.js')));
check('srcset entries are rewritten',
  rewritten.includes(`${P('https://example.com/a.png')} 1x, ${P('https://example.com/b.png')} 2x`));
check('inline style URLs are proxied', rewritten.includes(P('https://example.com/bg.png')));
check('meta refresh URLs are proxied', rewritten.includes(`3; url=${P('https://example.com/moved')}`));
check('CSS url() and @import are proxied',
  rewriteCss(`a{background:url(../img/x.png)}@import "/a.css";`, 'https://example.com/css/main.css', ORIGIN)
    .includes(`url("${P('https://example.com/img/x.png')}")`));
check('helper script has no closing script tag', !shimSource(ORIGIN, 'https://example.com/').includes('</script>'));
const shim = shimSource(ORIGIN, 'https://example.com/');
check('helper maps relative fetches and unwraps path-prefixed URLs',
  shim.includes(`P + '/p/'`) && shim.includes("new URL(u, REAL)"));
check('error page asks the Browser to show its notice',
  errorPage({ status: 403, title: 'Denied', message: 'No', url: 'https://example.com/' }).includes("__radon:'error'"));

/* ------------------------------------------------------------- live proxy */
async function viaProxy(target, { dest = 'iframe', headers = {} } = {}) {
  const request = new Request(`${ORIGIN}/p/${target}`, {
    headers: { 'sec-fetch-dest': dest, accept: 'text/html,...', ...headers },
  });
  return worker.fetch(request);
}

if (!OFFLINE) {
  const bad = await viaProxy('ftp://example.com/');
  check('non-http address is refused', bad.status === 400);

  const legacy = await worker.fetch(new Request(`${ORIGIN}/?url=${encodeURIComponent('https://example.com/')}`, {
    headers: { 'sec-fetch-dest': 'iframe' },
  }));
  check('older ?url= form still works', legacy.status === 200 && (await legacy.text()).includes('data-radon-proxy'));

  const landing = await worker.fetch(new Request(`${ORIGIN}/`));
  check('proxy root explains itself', landing.status === 200 && (await landing.text()).includes('RadonOS Browser proxy'));

  let redirectStatus = 0;
  let redirectLocation = '';
  let redirectBody = '';
  try {
    const redirect = await viaProxy('http://github.com/');
    redirectStatus = redirect.status;
    redirectLocation = redirect.headers.get('location') || '';
    redirectBody = await redirect.text();
  } catch (error) {
    redirectBody = String(error);
  }
  check('http → https redirect stays inside the proxy',
    redirectStatus >= 300 && redirectStatus < 400
    && redirectLocation.startsWith(`${ORIGIN}/p/`),
    `${redirectStatus} ${redirectLocation} ${redirectBody}`);

  const notModified = await worker.fetch(new Request(`${ORIGIN}/p/https://example.com/`, {
    headers: { 'sec-fetch-dest': 'iframe', 'if-none-match': 'W/"abc"' },
  }));
  check('conditional request does not crash the worker', notModified.status === 200 || notModified.status === 304, `${notModified.status}`);

  for (const site of [
    'https://example.com/',
    'https://en.wikipedia.org/wiki/Radon',
    'https://github.com/',
    'https://www.youtube.com/',
    'https://open.spotify.com/',
    'https://www.photopea.com/',
    'https://excalidraw.com/',
  ]) {
    try {
      const response = await viaProxy(site);
      const type = response.headers.get('content-type') || '';
      const body = await response.text();
      const headers = [...response.headers.keys()];
      const framed = headers.includes('x-frame-options') || headers.includes('content-security-policy');
      const ok = response.status === 200 && type.includes('text/html') && !framed
        && body.includes('data-radon-proxy') && body.includes(`${ORIGIN}/p/`);
      check(`${site} loads as a rewritten document`, ok, `status ${response.status} ${type} headers=${headers.join(',')} bytes=${body.length}`);
    } catch (error) {
      check(`${site} loads as a rewritten document`, false, String(error));
    }
  }

  try {
    const css = await viaProxy('https://cdn.jsdelivr.net/npm/normalize.css@8.0.1/normalize.css', { dest: 'style' });
    const cssType = css.headers.get('content-type') || '';
    const cssText = await css.text();
    check('stylesheet request is relayed as CSS', css.status === 200 && /css/.test(cssType) && cssText.length > 100, `${css.status} ${cssType}`);
  } catch (error) {
    check('stylesheet request is relayed as CSS', false, String(error));
  }

  try {
    const missing = await viaProxy('https://this-domain-does-not-exist-radonos.example/', { dest: 'iframe' });
    const missingBody = await missing.text();
    check('unreachable site gets the RadonOS error page',
      missing.status === 502 && missingBody.includes("__radon:'error'"), `${missing.status}`);
  } catch (error) {
    check('unreachable site gets the RadonOS error page', false, String(error));
  }

  const mountRequest = new Request('https://preview.example/proxy/p/https://example.com/', {
    headers: { 'sec-fetch-dest': 'iframe' },
  });
  const mounted = await handleRequest(mountRequest, {
    proxyOrigin: 'https://preview.example/proxy',
    mountPath: '/proxy',
  });
  const mountedBody = await mounted.text();
  check('mounted worker rewrites links to its mount path',
    mounted.status === 200 && mountedBody.includes('https://preview.example/proxy/p/https://'),
    `${mounted.status}`);
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} proxy checks passed`);
if (failed.length) process.exit(1);
