/**
 * Browser link helper unit test.
 *
 * Covers the pure module shared by every way into the RadonOS Browser:
 * address parsing, URL extraction, shortcut files, bookmark import/export and
 * local page URLs.
 *
 *   node tools/browser-test.mjs
 */
import {
  PROXY_ORIGIN, proxyUrl, proxyTarget, isProxyUrl, isEmbedDenied,
} from '../shared/browserProxy.js';
import {
  MAX_BOOKMARKS, SEARCH_URL, LOCAL_PREFIX,
  decodeEntities, trimUrlTail, normalizeUrlToken, isHttpUrl, urlKey,
  extractUrls, looksLikeAddress, searchUrl, addressesFromInput, normalizeAddress,
  hostLabel, titleFromUrl, localPageUrl, isLocalPageUrl, localPageName,
  parseShortcutFile, parseBookmarkHtml, parseBookmarkJson, parseBookmarkText,
  parseBookmarkFile, mergeBookmarks, exportBookmarksHtml, exportBookmarksJson,
} from '../shared/browserLinks.js';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const searchFor = (text) => `${SEARCH_URL}${encodeURIComponent(text)}`;

/* -------------------------------------------------------------- addresses */
check('bare domain gets https', normalizeAddress('example.com') === 'https://example.com/');
check('www domain keeps host and path', normalizeAddress('www.example.com/docs') === 'https://www.example.com/docs');
check('explicit http URL is kept', normalizeAddress('http://example.com/a?b=1') === 'http://example.com/a?b=1');
check('localhost uses http', normalizeAddress('localhost:3000') === 'http://localhost:3000/');
check('LAN IP with port uses http', normalizeAddress('192.168.1.5:8080/page') === 'http://192.168.1.5:8080/page');
check('invalid IPv4 is not treated as an address', normalizeUrlToken('999.1.1.1') === '' && !looksLikeAddress('999.1.1.1'));
check('protocol-relative URL becomes https', normalizeAddress('//cdn.example.com/x') === 'https://cdn.example.com/x');
check('wrapped URL is unwrapped', normalizeAddress('<https://example.com/a>') === 'https://example.com/a');
check('markdown link counts as an address', looksLikeAddress('[OpenAI](https://openai.com)') && normalizeAddress('[OpenAI](https://openai.com)') === 'https://openai.com/');
check('plain prose becomes a DuckDuckGo search', normalizeAddress('  radon os   browser ') === searchFor('radon os browser'));
check('sentence mentioning a domain stays a search', normalizeAddress('visit example.com today') === searchFor('visit example.com today'));
check('javascript: scheme becomes a search, never a URL', normalizeAddress('javascript:alert(1)') === searchFor('javascript:alert(1)'));
check('ftp: scheme becomes a search', normalizeAddress('ftp://example.com/file') === searchFor('ftp://example.com/file'));
check('e-mail address becomes a search', normalizeAddress('mail@example.com') === searchFor('mail@example.com'));
check('searchUrl encodes spaces and collapses runs', searchUrl('a  b') === searchFor('a b'));
check('empty input has no addresses', addressesFromInput('   ').length === 0 && normalizeAddress('') === null);

check('multiple URLs keep order', eq(
  addressesFromInput('example.com and https://foo.org/a'),
  ['https://example.com/', 'https://foo.org/a'],
));
check('newline-separated URLs all parse', eq(
  addressesFromInput('example.com\nhttps://foo.org'),
  ['https://example.com/', 'https://foo.org/'],
));
check('trailing punctuation is trimmed from URLs', eq(
  extractUrls('See https://example.com/a?b=1).'),
  ['https://example.com/a?b=1'],
));
check('duplicate URLs collapse', eq(
  extractUrls('example.com and https://example.com/'),
  ['https://example.com/'],
));
check('ftp URLs are not extracted', extractUrls('ftp://example.com/file').length === 0);
check('embedded domain inside another word is skipped', extractUrls('foo@example.com').length === 0);
check('looksLikeAddress accepts localhost and rejects phrases', looksLikeAddress('localhost:3000')
  && !looksLikeAddress('example.com is nice') && !looksLikeAddress('just words'));
check('isHttpUrl only accepts http(s)', isHttpUrl('https://example.com') && !isHttpUrl('ftp://example.com') && !isHttpUrl('javascript:alert(1)'));
check('urlKey ignores host case and trailing slash', urlKey('HTTPS://Example.com/Path/') === urlKey('https://example.com/Path'));
check('hostLabel drops www', hostLabel('https://www.example.com/a') === 'example.com');
check('titleFromUrl makes a readable title', titleFromUrl('https://example.com/hello-world?x=1') === 'hello world');
check('trimUrlTail removes unmatched brackets and wrappers unwrap', trimUrlTail('https://example.com/a)') === 'https://example.com/a' && normalizeUrlToken('(https://example.com/a)') === 'https://example.com/a');
check('decodeEntities handles named and numeric entities', decodeEntities('a &amp; &#x41; &#66;') === 'a & A B');

/* --------------------------------------------------------- shortcut files */
check('.url shortcut parses', parseShortcutFile('site.url', '[InternetShortcut]\r\nURL=https://example.org/page\r\n') === 'https://example.org/page');
check('.webloc shortcut parses and decodes entities', parseShortcutFile('site.webloc', '<?xml version="1.0"?><plist><dict><key>URL</key><string>https://example.org/?a=1&amp;b=2</string></dict></plist>') === 'https://example.org/?a=1&b=2');
check('.desktop shortcut parses', parseShortcutFile('site.desktop', '[Desktop Entry]\nType=Link\nURL=https://example.net/\n') === 'https://example.net/');
check('shortcut file without URL is empty', parseShortcutFile('empty.url', '[InternetShortcut]\nIconFile=x.ico\n') === '');

/* -------------------------------------------------------------- bookmarks */
const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE>
<DL><p>
  <DT><A HREF="https://example.com/a?x=1&amp;y=2" ADD_DATE="1">Example &amp; Co</A>
  <DT><A HREF="https://example.com/a?x=1&amp;y=2">Duplicate</A>
  <DT><A HREF="javascript:alert(1)">Bad</A>
  <DT><A HREF="https://www.other.org/">Other</A>
</DL><p>`;
const parsedHtml = parseBookmarkHtml(html);
check('bookmark HTML parses anchors, decodes entities and dedupes', eq(parsedHtml, [
  { title: 'Example & Co', url: 'https://example.com/a?x=1&y=2' },
  { title: 'Other', url: 'https://www.other.org/' },
]));
check('bookmark JSON accepts RadonOS export shape', eq(
  parseBookmarkJson(JSON.stringify({ bookmarks: [{ title: 'A', url: 'example.com' }, 'https://b.org/'] })),
  [{ title: 'A', url: 'https://example.com/' }, { title: 'b.org', url: 'https://b.org/' }],
));
check('bookmark JSON rejects non-http schemes', parseBookmarkJson(JSON.stringify([{ url: 'chrome://settings' }, { url: 'file:///etc/passwd' }])).length === 0);
check('bookmark text parses markdown, pipe titles and plain links', eq(
  parseBookmarkText('- [Docs](https://docs.example.com/a)\nRadon | https://radon.example.com\nhttps://plain.example.com/path'),
  [
    { title: 'Docs', url: 'https://docs.example.com/a' },
    { title: 'Radon', url: 'https://radon.example.com/' },
    { title: 'plain.example.com', url: 'https://plain.example.com/path' },
  ],
));
check('parseBookmarkFile picks JSON by extension', parseBookmarkFile('backup.json', JSON.stringify([{ title: 'J', url: 'https://j.example' }]))[0]?.title === 'J');
check('parseBookmarkFile sniffs Netscape HTML', parseBookmarkFile('bookmarks', html).length === 2);
check('parseBookmarkFile parses plain txt lists', parseBookmarkFile('links.txt', 'example.com/page\nhttps://two.example/')[0]?.url === 'https://example.com/page');

const merged = mergeBookmarks(
  [{ id: 'keep', title: 'Example', url: 'https://example.com/' }],
  [{ title: 'Dup', url: 'https://example.com' }, { title: '', url: 'www.new.org/x' }, { title: 'Bad', url: 'javascript:x' }],
);
check('mergeBookmarks keeps existing id, skips duplicates, titles new ones', merged.added === 1 && merged.skipped === 2
  && merged.bookmarks.length === 2 && merged.bookmarks[0].id === 'keep'
  && merged.bookmarks[1].title === 'new.org' && merged.bookmarks[1].url === 'https://www.new.org/x');
check('mergeBookmarks enforces limit', mergeBookmarks([], [{ url: 'a.com' }, { url: 'b.com' }, { url: 'c.com' }], { limit: 2 }).bookmarks.length === 2);
check('MAX_BOOKMARKS is 200', MAX_BOOKMARKS === 200);

const exportedHtml = exportBookmarksHtml([{ title: 'A & B', url: 'https://example.com/?a=1&b=2' }, { title: 'Bad', url: 'ftp://x' }]);
check('HTML export is Netscape format, escapes and round-trips', exportedHtml.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>')
  && exportedHtml.includes('A &amp; B') && !exportedHtml.includes('ftp://')
  && eq(parseBookmarkHtml(exportedHtml), [{ title: 'A & B', url: 'https://example.com/?a=1&b=2' }]));
const exportedJson = exportBookmarksJson([{ title: 'Example', url: 'https://example.com/' }, { title: 'Bad', url: 'mailto:x@y.z' }]);
check('JSON export round-trips through the parser', eq(
  parseBookmarkJson(exportedJson),
  [{ title: 'Example', url: 'https://example.com/' }],
));

/* ------------------------------------------------------------ local pages */
const local = localPageUrl('My Page.html');
check('local page URL encodes the file name', local === `${LOCAL_PREFIX}My%20Page.html` && isLocalPageUrl(local) && localPageName(local) === 'My Page.html');
check('non-local URLs are not local pages', !isLocalPageUrl('https://example.com/') && localPageName('https://example.com/') === '');

/* ------------------------------------------------------------- proxy */
check('proxy URL mounts the real address on the proxy path', proxyUrl('https://en.wikipedia.org/wiki/Radon', PROXY_ORIGIN)
  === `${PROXY_ORIGIN}/p/https://en.wikipedia.org/wiki/Radon`);
check('proxy URL round-trips the real address',
  proxyTarget(proxyUrl('https://github.com/a/b?x=1&y=2', PROXY_ORIGIN), PROXY_ORIGIN) === 'https://github.com/a/b?x=1&y=2');
check('proxy URL detection rejects plain addresses',
  isProxyUrl(proxyUrl('https://github.com/', PROXY_ORIGIN), PROXY_ORIGIN) && !isProxyUrl('https://github.com/', PROXY_ORIGIN));
check('sign-in and payment walls are detected', isEmbedDenied('https://accounts.google.com/ServiceLogin')
  && isEmbedDenied('https://www.paypal.com/checkout') && !isEmbedDenied('https://github.com/login')
  && !isEmbedDenied('https://en.wikipedia.org/wiki/Radon'));

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} browser link checks passed`);
if (failed.length) process.exit(1);
