<div align="center">

<img src="assets/logo.svg" width="72" alt="RadonOS">

# RadonOS

**A virtual desktop environment that replaces your browser's new tab page.**

Manifest V3 · zero runtime dependencies · offline-first · works in Chrome, Edge, Brave, Vivaldi, Opera. Tested on Helium

</div>

---

RadonOS started from a YouTube video where someone built a basic operating system in a browser. I decided to expand on it, a lot.

Nothing leaves your machine. There is no backend, no account, no telemetry and no remote asset:
every icon, sound and wallpaper gradient is generated locally.

**[Try it without installing anything →](https://kaasper91.github.io/RadonOS/)** the same
desktop, published as a static app on GitHub Pages (see [Hosted version](#hosted-version)).

## Contents

- [Feature tour](#feature-tour)
- [Install and test in a Chromium browser](#install-and-test-in-a-chromium-browser)
- [Hosted version](#hosted-version)
- [Development workflow](#development-workflow)
- [Architecture](#architecture)
- [Adding your own app](#adding-your-own-app)
- [Verification](#verification)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Limitations and roadmap](#limitations-and-roadmap)

## Feature tour

| System | What it does |
| --- | --- |
| **Desktop** | Wallpaper engine (8 gradients, custom image URL, uploaded image stored in IndexedDB, dim + blur), draggable auto-snapping icon grid, marquee selection, right-click menus, "new shortcut"/"new note", sort and refresh, drag-and-drop file import into `Downloads`, or drop a link on the desktop to open it in the Browser. |
| **Window manager** | Floating windows with drag, 8-way resize, maximise/restore (double-click the title bar), edge snapping (left/right/top), **tiling layouts** (halves, quadrants, thirds, centred) via API, commands and `Alt`+`Shift` shortcuts, minimise with animation, z-order focus, keyboard cycling, per-app minimum sizes, and session restore after a reload. |
| **Top panel** | Applications menu, search, the dock with running-app indicators, show-desktop strip, system tray (performance popover, volume with Web Audio master gain, Battery API status, theme toggle, notification centre) and a live clock with a month calendar. |
| **Start menu** | Pinned app grid plus a unified search over apps, actions, bookmarks, **files in the virtual file system**, your real browser tabs (extension mode), and a typed address or web search that opens in the Browser. Footer with user, settings, about, lock and restart. |
| **Command bar** | `Alt`+`Shift`+`K` (or just `>` on the desktop) opens a spotlight that searches open windows, apps, 18 system commands, bookmarks, files and the web in one ranked list — typing an address opens it in the Browser, plain words search the web; fuzzy matching, grouped results, `↑`/`↓`/`Tab`/`↵`, single-key execution. |
| **Control center** | Quick settings from the tray: brightness (overlay, not a filter), glass blur + saturation, master volume, theme and palette, dock placement/alignment, reduce motion, clock options. Sliders preview live and persist once per gesture. |
| **Widgets** | Live weather (Open-Meteo with offline demo fallback), autosaving sticky note, bookmark list with in-place add/remove (addresses are normalized and de-duplicated; **All bookmarks** opens the Browser library), and a measured session footer (window count, local data size). |
| **Files** | Sidebar quick access, breadcrumbs, back/forward/up history, list + grid views, recursive search, new folder/file, uploads, drag-and-drop import, image preview, download (Blob out to disk), rename, duplicate, properties, multi-select, trash, restore and empty-trash. |
| **Notepad** | Opens and saves into the virtual file system, save-as, download, open-by-search dialog, word wrap and font toggles, live char/word/line counts, toolbar New / Open / Save buttons, "show in Files". |
| **Terminal** | 28 built-in commands over the *real* file system with quoting, `>` redirection, tab completion, history, `Ctrl+C` to cancel the current line: `ls -l`, `cat`, `mkdir`, `touch`, `rm`, `mv`, `cp`, `open` (apps, full URLs and bare domains), `web` (open a site or search the web in the Browser), `theme`, `wallpaper`, `notify`, `calc`, `df`, `mem`, `uname`, `vfs` (ls/cat/write/rm/du/find/dotfiles), `radonpkg`, `neofetch`, `tabs`, `exit`. Installed packages extend the command table live. |
| **radonpkg** | A real (offline) package manager: `radonpkg search|install|remove|list|info` installs six CLI tools (`json`, `base64`, `uuid`, `hash`, `sysmon`, `tidy`), writes a manifest to `/System/Packages`, and retires the command again on removal. |
| **Browser** | Tabs, each with its own frame and history, so switching never reloads a page and `Alt`+`Shift`+`=` / `-` add and close them while `[` / `]` step between them; per-tab back/forward, bookmark star, quick-link home screen and real embedding for frame-blocking sites: in the extension a session-scoped `declarativeNetRequest` rule drops `X-Frame-Options` / CSP `frame-ancestors` from sub-frames in the tabs that show RadonOS (`shared/framePolicy.js`), so Google, YouTube, GitHub or Spotify load in the Browser window itself — every site, not just a host list, while ordinary tabs keep their protection. Without the extension (hosted build), a site known to block framing gets an in-page notice with **Try to embed anyway** and **Copy URL**; no separate or linked window is opened. **Every way in:** type or paste an address, bare domain, `localhost`/IP, markdown link or search words (several URLs at once open extra tabs); pick a bookmark or quick link on the home screen; use the bookmarks & history drawer (add/remove, import browser HTML / RadonOS JSON / pasted links by file picker or drop, export HTML/JSON, history, recently closed); drop a link, several URLs, an HTML anchor, a `.url`/`.webloc`/`.desktop` shortcut, a bookmark file or a local `.html` page onto the Browser's own surfaces — home, tab strip, toolbar, blocked panel or library (tab strip/toolbar opens a new tab, elsewhere the current one); drop a link on the desktop, or open `.html`/shortcut files from Files (double-click or **Open in Browser**); use the command bar, start-menu search, Terminal (`open`, `web`) or the desktop **Open website in Browser…** menu and shortcuts (bare domains accepted); deep-link with `?url=`, `?open=`, `?path=` or `?app=browser&library=bookmarks|history`, or call `RadonOS.openUrl(url)`; in the extension, right-click a link, page or selection for the RadonOS menus, or type `radon` in the address bar and enter a site or search. Local `.html` pages render from a Blob in a sandbox without same-origin access (scripts run, the desktop stays safe) under a `radon-local:///` address and cannot be bookmarked or sent to a real tab. |
| **Media** | Playlist from `/Music` and `/Videos`, audio player with a canvas visualiser (Web Audio analyser, synthesised fallback for CORS-restricted streams), video element, stream URLs, YouTube embeds, shuffle/repeat/volume/seek. Repeat cycles off → playlist → this song, and the button switches to a `1` glyph (`repeat-one`) while it loops one track. |
| **Shell** | A flat top panel, Linux-style: Applications menu and search on the left, the dock (pinned apps plus whatever runs, with running and active indicators) in the middle, and the tray, monospace clock and show-desktop button on the right. Dark window headerbars, monochrome app glyphs and draggable sticky notes that live on the wallpaper. |
| **Apps** | Twelve apps in total: Files, Browser, Terminal, Notepad, Media and Settings plus **Calculator** (own expression parser, CSP-safe), **Clock** (world clocks + stopwatch), **Calendar** (a note per day), **Notes** (pin any note to the desktop), **System Monitor** (windows, heap, storage) and **Help** (live shortcut list, apps, tips). |
| **Desktop editing** | Right-click the wallpaper for Open website in Browser…, New shortcut (bare domains accepted), New note, Sort icons and Restore app icons; icons drag to reorder, a right-click on an app icon removes it from the desktop, and sticky notes drag, edit in place and delete on their own. |
| **Settings** | Five categories that drill into subcategory pages with a breadcrumb and circular back button. Appearance (theme dark/light/auto, 9 accents + custom colour, 4 palettes, liquid-glass blur/saturation/brightness, wallpaper presets/URL/upload, dim/blur, lock screen clock/session details/dimming/start lock and an optional password), Desktop (widgets, weather city + units, icon labels, layout reset, dock position + app-strip alignment, boot animation, reduced motion), System (user name, clock format, badge clock, sounds and volume, lock/restart), Storage (usage bars, JSON export/import, trash cleanup, reset, full erase) and About (runtime stats, shortcuts, features). |

Everything is themed through CSS custom properties, so light/dark, palette, glass and accent changes apply
instantly to every open window through a `chrome.storage` subscription. The default session is a neutral
grey desktop with one violet accent, monochrome glyphs and dark headerbars, laid out like a Linux desktop:
a flat top panel with the Applications menu, search, dock, tray and a monospace clock. Four palettes
(Graphite, Lavender, Sage, Peach) retint the same surfaces in both modes, `shared/themeEngine.css` owns the
surface and radius tokens, and the dock is a `data-dock` attribute that flips the panel, window layer,
start menu and popovers together.

## Install and test in a Chromium browser

1. Open the extensions page in your browser:
   - Chrome / Brave / Vivaldi / Opera: `chrome://extensions`
   - Edge: `edge://extensions`
   - Helium: `helium://extensions` (or the equivalent Chromium page)
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `radonos/` folder (the one containing `manifest.json`).
4. Click **Open a new tab** — or press `Alt+Shift+Z` (the extension command). The RadonOS desktop should appear.
5. Optional: click the toolbar icon (the atom) to open the desktop in a new tab; right-click a link to
   **Open link in RadonOS** / **Save link to RadonOS bookmarks**, right-click the page for **Open this
   page in RadonOS Browser**, select text and choose **Open “…” in RadonOS Browser**, or type `radon`
   in the address bar followed by a site address or search words.

To carry the extension to another machine, pack it first: `npm run ext:build` writes
`dist/radonos-extension-<version>.zip` (68 files, ~232 KiB zipped, no tooling or docs inside) and the same
tree signed as `dist/radonos-extension-<version>.crx` (CRX3). Unzip the archive and load the folder
with step 3 — the zip is also what a store listing takes. A `.crx` installs by dragging it onto
`chrome://extensions` on Linux, while Chrome and Edge refuse off-store CRX installs on Windows and
macOS; there, unzip and load unpacked. The signing key is `dist/radonos-extension.pem` (git-ignored):
keep it, and every build with it keeps the same extension id.

**Verify it is live** (takes 30 seconds):

- Paste `chrome-extension://<your-extension-id>/newtab/index.html` into the address bar — the desktop
  should load there too.
- Open a window, drag it to the left edge to snap, minimise it, then reload the tab: the session comes back.
- Open **Terminal**, run `neofetch`, then `ls /Documents` — you should see `Welcome.txt` and
  `RadonOS Cheatsheet.md`.
- Right-click the desktop → **Change background** to confirm the Settings app can reach the desktop.

## Hosted version

RadonOS also runs as a plain website, which is the fastest way to try it and needs no extension at all.
Because every `chrome.*` call already funnels through `shared/platform.js`, the hosted build uses the
localStorage + BroadcastChannel fallback and behaves almost identically. It has no access to your real
browser tabs (start-menu search then covers apps, actions, bookmarks and files) and cannot set the toolbar
badge clock. The Browser's address bar, bookmarks, import/export, drag-drop, deep links and local pages
work in both builds, but **frame-blocking sites (Google, YouTube, GitHub, Spotify, …) only load inside the
Browser window in the extension**: the hosted build cannot strip `X-Frame-Options`/CSP framing headers, so
it shows an in-page notice there (`Try to embed anyway` / `Copy URL`). The extension also adds the
right-click menus, the `radon` address-bar keyword and that in-frame loading.

| Environment | URL |
| --- | --- |
| Production (GitHub Pages) | <https://kaasper91.github.io/RadonOS/> |

The site lives at `https://<user>.github.io/RadonOS/`, i.e. on a **project subpath** rather than an
origin root, so the build only ever emits relative URLs — which also means the same `site/dist/` works
on a user page, a custom domain or any other static host.

```bash
npm run site:build   # assemble site/dist (71 files, ~718 KiB) with the origin root as base
npm run site:build -- --base /RadonOS   # the project-page shape CI builds
npm run site:dev     # build, then serve site/dist the way GitHub Pages would, on :8787
npm run site:test    # crawl that build over HTTP (pass an origin for a deployment)
npm run ext:build    # pack the extension as dist/radonos-extension-<version>.zip
node tools/e2e.mjs --url=https://your-deployment/   # full UI suite against a live origin
```

How it is published:

- **`.github/workflows/pages.yml`** — on every push to `main` (and on demand) it builds the site, uploads
  `site/dist` as the Pages artifact and deploys it. There is nothing to install: the build is plain Node.
  One-time setup per repository: **Settings → Pages → Source: GitHub Actions**.
- **`tools/build-site.mjs`** — copies `newtab/`, `apps/`, `shared/`, `icons/` and `assets/` into
  `site/dist/`, generates the two entry documents, injects a `<meta>` CSP into every document (GitHub
  Pages cannot send response headers), and refuses to ship maps, keys, the extension manifest or tooling.
- **`index.html` + `404.html` + `site/redirect.js`** — the only URL behaviour a static host cannot do on
  its own. `/` and unknown paths both load the redirect script, which sends the visitor to `newtab/`
  keeping the query string and hash, so `?app=terminal` still deep-links. The script resolves the desktop
  from its own `<script src>`, so it works under a subpath and at any depth; it is external because the
  CSP forbids inline scripts, and both documents carry a `<noscript>` refresh as a fallback.
- **The base path is baked in — for `404.html` only.** GitHub Pages serves it *at the requested URL*,
  so a relative `redirect.js` inside it would resolve to `/RadonOS/a/b/redirect.js` on a miss below
  `/a/b/`. The build therefore takes `--base`/`SITE_BASE`; the workflow derives it from the repository
  name and switches to the origin root for a `<user>.github.io` page or when the `PAGES_CUSTOM_DOMAIN`
  variable is set. `index.html` needs no base at all — it is always served from the site root, so its
  links stay relative and follow the domain on their own. Every app document is relative too.
- **`.nojekyll`** — the artifact is published verbatim, and this also keeps `_`-prefixed paths intact if
  the site is ever switched to branch publishing.
- **No server state at all.** Settings, files and wallpapers stay in the visitor's browser; Pages only
  serves files. There is no auth, no database and no secret.

The policy keeps `frame-src *` and `style-src 'unsafe-inline'` because the desktop embeds its own apps in
same-origin iframes and themes itself with inline custom properties. `frame-ancestors` cannot be expressed
in a meta tag, so on GitHub Pages it is simply absent.

### Changing the URL

The deployment follows the repository, so the two common moves need no code edit — rename the repository
and the next push rebuilds with the new base path:

| You want | Do this |
| --- | --- |
| A different project path, `/<repo>/` | Rename the repository. The workflow recomputes the base from the name, and the site moves with it. |
| An origin-root site, `https://<user>.github.io/` | Name the repository `<user>.github.io`; the workflow then builds with an empty base. |
| Your own domain, e.g. `radon.os` | **Settings → Pages → Custom domain**, add the DNS records below, enable *Enforce HTTPS*, then set the `PAGES_CUSTOM_DOMAIN` repository variable (**Settings → Secrets and variables → Actions → Variables**) so `404.html` stops prefixing `/RadonOS/`. |

DNS for a custom domain, pointing at GitHub Pages:

- **Subdomain** (`os.example.com`): a `CNAME` record to `<user>.github.io`.
- **Apex/root** (`example.com`): `A` records to `185.199.108.153`, `185.199.109.153`, `185.199.110.153`,
  `185.199.111.153`, plus `AAAA` records to `2606:50c0:8000::153`, `2606:50c0:8001::153`,
  `2606:50c0:8002::153`, `2606:50c0:8003::153` — or an `ALIAS`/`ANAME` to `<user>.github.io` if your
  DNS provider supports it.

After the domain is verified and *Enforce HTTPS* is on, GitHub serves the site from the new domain and
redirects the old `github.io` URL to it. Then redeploy (push, or *Re-run all jobs*) so the 404 page picks
up the root base, and update the links in this README.

> The virtual file system and settings live in the browser's per-origin storage, so they do **not** follow
the site to a new domain — export from **Settings → Storage** beforehand if you want to carry data over.

**Troubleshooting**

| Symptom | Fix |
| --- | --- |
| `https://<user>.github.io/RadonOS/` returns 404 | Pages is not enabled yet: **Settings → Pages → Source: GitHub Actions**, then re-run the `Deploy to GitHub Pages` workflow (a new push works too). |
| The hosted site still shows an older build | Check the latest `Deploy to GitHub Pages` run in the Actions tab; Pages serves the last successful deployment. GitHub Pages caches CSS and JavaScript for up to 10 minutes, so hard-refresh with `Ctrl`/`Cmd`+`Shift`+`R`. A saved appearance also keeps your old accent and dock position until you change it in **Settings → Appearance** or **Settings → Desktop**. |
| New tabs still show the old page | Another extension is overriding the new tab page (e.g. a theme or a search extension). Disable it, or use step 5 above. |
| `Service worker (Inactive)` in `chrome://extensions` | Normal for MV3: it starts on demand. Click *Inspect views → service worker* to see its console. |
| Nothing appears after editing files | Click the ↻ **Reload** button on the RadonOS card in the extensions page. |
| Files disappeared | RadonOS data lives in the browser profile's own origin storage. Incognito windows and other profiles have their own virtual disk; "Clear browsing data → Cookies and site data" removes it. |

> **Note for Chrome/Edge 137+:** `--load-extension` on the command line is disabled in recent stable
> builds, so automated suites cannot launch the extension directly. Load it once by hand as above
> (developer mode), then use `npm run e2e:web` for automation — see [Verification](#verification).

## Development workflow

The whole desktop and every app also runs over `http://localhost` — no bundler, no build step, no deps.

```bash
cd radonos
npm run dev            # serves http://127.0.0.1:4173/newtab/index.html
```

Open that URL (or `http://127.0.0.1:4173/apps/notepad/index.html`) in any Chromium browser.
`shared/platform.js` detects that `chrome.*` is missing and transparently falls back to
`localStorage` + `BroadcastChannel`, so settings, wallpaper and the virtual file system behave
identically while you iterate with hot reload.

| Script | Purpose |
| --- | --- |
| `npm run dev` | Static dev server for the whole extension (correct MIME types, no cache). |
| `npm run icons` | Regenerates `icons/icon-{16,32,48,128}.png` from the SDF renderer in `tools/make-icons.mjs`. |
| `npm run validate` | Structural checks: manifest, every referenced file, every ES import, MV3 CSP violations. |
| `npm test` | `validate` + service-worker unit suite + platform abstraction suite + browser link-helper suite. |
| `npm run test:browser` | Address parsing, URL extraction, shortcut files and bookmark import/export helpers (`shared/browserLinks.js`). |
| `npm run e2e:web` | Full 19-scenario desktop walkthrough in a real headless Chromium (see below). |
| `npm run e2e` | Same suite against the installed extension; auto-falls back to web mode when the browser refuses CLI loading. |
| `node tools/shots.mjs` | Visual check: captures the desktop, start menu, command bar, modal, menu, every app window and light mode into `.shots/`. |

## Architecture

```
radonos/
├── .github/workflows/pages.yml  Builds site/dist and deploys it to GitHub Pages
├── site/                    Hosted flavour: redirect.js + generated dist/ (the Pages artifact)
├── manifest.json            MV3 manifest: new tab override, action, permissions, commands
├── background.js            Service worker: install defaults, context menus, alarms,
│                            badge clock, notifications, link hand-off, message bridge
├── newtab/                  The desktop itself (chrome_url_overrides.newtab)
│   ├── index.html           Static chrome: wallpaper, desktop, window layer, taskbar, start menu, lock screen
│   ├── style.css            Desktop shell styling (windows, taskbar, menus, widgets, popovers, animations)
│   ├── boot.js              Boot sequence, global RadonOS API (openApp/openUrl), deep links, session restore, error screen
│   ├── windowManager.js     Window lifecycle: open/close/minimise/maximise/drag/resize/snap/z-order/persist
│   ├── desktop.js           Icon grid, drag + auto-snap, marquee select, context menus, file drop
│   ├── taskbar.js           Running apps, start menu + search, tray popovers, notifications, about, lock
│   ├── commandBar.js        Alt+Shift+K spotlight: fuzzy search, ranking, keyboard-first execution
│   ├── dock.js              Taskbar dock: pinned apps, running windows, pin/unpin menus
│   ├── keys.js              Shell shortcut dispatch: one handler for desktop and app-window keys
│   ├── shortcutHelp.js      Shortcut card (Alt+Shift+?): grouped overview of every binding
│   ├── controlCenter.js     Quick settings: display, sound, appearance, dock, behaviour
│   └── widgets.js           Weather, sticky note, bookmarks, performance monitor
├── apps/                    One folder per app window (html + css + app.js, loaded in an iframe)
│   ├── browser/             Tabs, address bar, home, library drawer (bookmarks/history/import/export)
│   ├── explorer/  notepad/  terminal/  media/  settings/
├── shared/                  The "kernel" shared by the desktop and every app
│   ├── platform.js          chrome.* abstraction with the http/dev fallback
│   ├── settings.js          Defaults, deep merge, live subscriptions
│   ├── idb.js               Promise wrapper around IndexedDB (kv + nodes stores)
│   ├── fs.js                Virtual file system: folders, files, trash, search, stats, change events
│   ├── browserLinks.js      Address parsing, URL extraction, shortcut files, bookmark import/export
│   ├── theme.js             Accent colours, palettes, glass/brightness/dock tokens, wallpapers
│   ├── themeEngine.css      Design-system layer: glass tokens, 4 palettes, ranges, segmented, swatches
│   ├── storageManager.js    Unified persistence facade: POSIX-style VFS paths, config, dotfiles, capacity
│   ├── radonpkg.js          Package catalogue, installer and the six CLI tools it contributes
│   ├── registry.js          App catalogue (id, icon, size, category) used by desktop/start menu/terminal
│   ├── icons.js             Inline SVG icon set + RadonOS atom mark
│   ├── shortcuts.js         Shortcut registry: Alt+Shift defaults, matching, migration, hints
│   ├── ui.js                Toasts, modals, prompts, confirms, context menus, formatters, app helpers
│   ├── framePolicy.js       Frame-blocking headers, RadonOS-tab detection, and the
│   │                        session-scoped declarativeNetRequest rule that drops them
│   ├── lock.js              Lock-screen settings plus the salted PBKDF2 password hash and check
│   ├── audio.js             Synthesised OS sounds behind a master volume
│   ├── base.css / app.css   Design tokens + shared app chrome (toolbar, sidebar, lists, editor, terminal)
│   └── ...
├── assets/logo.svg          Logomark for docs
├── icons/                   Generated PNG icons
└── tools/                   Dev server, icon renderer, validators, hosted build, extension packager
                             and the five harnesses
```

### How the pieces talk

```
        ┌──────────────────────── background.js (service worker) ───────────────────────┐
        │ install defaults · context menus · alarms · badge clock · notifications      │
        └───────▲─────────────────────────▲───────────────────────────▲─────────────────┘
                │ runtime.sendMessage        │ chrome.storage          │ tabs.create
                │ (OPEN_APP/NOTIFY/…)        │ (settings, bookmarks)   │
   ┌────────────┴───────────────────────────┴─────────────────────────┴────────────────┐
   │ newtab/  desktop tab (the OS shell)                                              │
   │  windowManager  ──►  iframe per app window                                       │
   │  taskbar / desktop / widgets  ──►  shared/settings + shared/theme                │
   └────────────┬────────────────────────────────────────────────────────────────────┘
                │ same origin: shared/fs.js (IndexedDB), BroadcastChannel('radonos-fs'),
                │ parent.RadonOS API for app → shell calls
   ┌────────────▼────────────────────────────────────────────────────────────────────┐
   │ apps/*  sandboxed window documents (Files, Notepad, Terminal, Browser, Media,   │
   │         Settings) — each imports shared/* directly and can open other apps      │
   └─────────────────────────────────────────────────────────────────────────────────┘
```

- **Settings** live in `chrome.storage.local` under one `settings` key, so the service worker, the shell
  and every iframe read the same values. `shared/settings.js` deep-merges defaults, keeps a cache and
  fans out changes; `shared/theme.js` turns them into CSS custom properties.
- **Files** live in IndexedDB (`radonos` → `nodes` store). `shared/fs.js` is the only writer and emits
  change events on a `BroadcastChannel`, so saving in Notepad refreshes the Files window instantly.
- **The shell API** is exposed as `window.RadonOS` (`openApp`, `openUrl`, `windows`, `notify`, `showAbout`, `fs`,
  `updateSettings`). Apps use the helpers in `shared/ui.js` (`openApp`, `notifyOwner`, `closeSelf`,
  `windowId`) which degrade gracefully when a page is opened standalone.
- **Window identity** is passed to each iframe as `?wid=<window-id>`, which is how `closeSelf()` closes
  the right window (used by `exit` in the terminal).

### Virtual file system schema

```js
// IndexedDB: radonos → nodes (keyPath: id), indexes: parent, name
{
  id: 'uuid', parentId: 'root' | 'trash' | 'uuid',
  name: 'Welcome.txt', kind: 'folder' | 'file',
  mime: 'text/plain', size: 566,
  content: 'text…' | Blob,          // strings for text, Blobs for binaries
  createdAt, updatedAt, origin      // origin remembers the pre-trash parent
}
```

Root folders (`Documents`, `Pictures`, `Downloads`, `Music`, `Videos`), the `Trash` folder and two
seeded documents are created — and repaired — idempotently on first boot.

### Window manager API

```js
wm.open(appId, { args, rect, title, singleton, minimized, maximized }) // → window record
wm.focus(id) · wm.minimize(id) · wm.toggleMinimize(id) · wm.maximize(id)
wm.restoreSize(id) · wm.close(id) · wm.cycle() · wm.minimizeAll() · wm.toggleShowDesktop()
wm.list() · wm.findByApp(appId) · wm.activeId · wm.subscribe(handler) · wm.workArea
```

## Adding your own app

1. Add a folder `apps/myapp/` with `index.html` (link `../../shared/base.css` and `../../shared/app.css`),
   `style.css` and `app.js` (an ES module — no inline scripts, MV3 forbids them).
2. Register it in `shared/registry.js`: `{ id: 'myapp', name: 'My App', icon: 'star', color: '#f5b544',
   src: '../apps/myapp/index.html', width, height, minWidth, minHeight, singleton, category }`.
3. Read launch arguments with `new URLSearchParams(location.search)`, and use `openApp('explorer', { path })`
   from `shared/ui.js` to hand files to another app.
4. Reload the extension. The app now appears on the desktop, in the start menu, in search, in the
   terminal (`apps`, `open myapp`) and in the taskbar automatically. `npm run site:build` picks it up
   for the hosted build too — nothing else to register.

## Verification

Everything below is runnable. The structural, service-worker, platform and hosted-build rows were run against this tree; the two end-to-end rows need a local Chromium.

| Suite | Command | Coverage |
| --- | --- | --- |
| Structural | `npm run validate` | Every project file; manifest parses, MV3 version, required permissions, every manifest/HTML/ES-module reference resolves, no inline handlers, `javascript:` URLs, `eval` or `new Function`. |
| Service worker | `npm run test:sw` | 30 checks against a chrome.* stub: install defaults, alarm + badge clock, six context menus (link, page, selection, save and open), the `radon` omnibox keyword (address and search), link/bookmark hand-off, `GET_TABS` filtering, `OPEN_APP`, `NOTIFY`, `SAVE_BOOKMARK` (incl. idempotency), removal of the old profile-wide frame rule, the session-scoped frame-header rule (removes `X-Frame-Options`/`Frame-Options`/CSP from sub-frames in RadonOS tabs only; adds, keeps and removes tabs as RadonOS tabs open, call `FRAME_UNLOCK` or close), unknown messages, command and toolbar entry points. |
| Platform layer | `npm run test:platform` | 20 checks covering both branches of `shared/platform.js`: chrome.storage round-trips and change events, tab search/query/open, runtime messaging, extension URL building; then the localStorage/BroadcastChannel fallback used by the dev server. |
| Browser helpers | `npm run test:browser` | 47 checks over `shared/browserLinks.js`: address normalization (bare domains, `localhost`/IP, protocol-relative, wrapper unwrap, search fallback, blocked schemes), multi-URL extraction and de-duplication, `.url`/`.webloc`/`.desktop` shortcuts, Netscape HTML/JSON/text bookmark import, de-duplicating merge, HTML/JSON export round-trips and local-page URLs. |
| End-to-end | `npm run e2e:web` | 19 scenario groups in a real headless Chromium driving the actual UI: shell boot, Files listing, Notepad file load, Terminal commands creating real files, window drag/resize/maximize/minimize/focus/work-area clamping, start-menu search across apps/actions/files, tray calendar + notifications + theme persistence + lock screen, full VFS round-trip (create/rename/trash/restore/search), every Settings category drill-down and back, Browser frame-blocking notice without linked windows (in-page notice, in-tab retry, no linked controls), Media library + transport, window tiling (halves/quadrants/thirds + `Alt`+`Shift` shortcut), **command-bar ranking/execution/`Alt`+`Shift`+`K`**, **keyboard shortcuts (unique Alt+Shift defaults, app/window/theme/card/start/control/lock/browser keys, tooltips, plain typing inside a field)**, **control-center palette + top dock + glass blur persistence**, **storageManager + radonpkg round-trip**, **Terminal `uname`/`vfs`/`radonpkg`**, **Browser entry points (home bookmarks, library import/history, drag-drop hint, sandboxed local HTML, search fallback, multi-URL tabs)**, and session restore after a reload. |
| Hosted build | `npm run site:test` | 65 checks against a running GitHub Pages build: the `/` redirect document (and its no-JS fallback), the redirect script resolving the desktop **and keeping `?app=`/hash** (executed against stubs, not just grepped), `404.html` references loading **from a deep path**, trailing-slash directory redirects, POST rejection, 404s, every document and every referenced asset (status + MIME), no root-absolute URLs outside the site prefix, no `chrome-extension://` links, no tooling/keys/maps/Worker leftovers, and `.nojekyll` present. |
| Deployed | `node tools/site-test.mjs <origin>` | The same 65 checks against a live origin, e.g. `https://kaasper91.github.io/RadonOS`. |
| End-to-end | `node tools/e2e.mjs --url=<origin>` | The full 19-group UI suite in headless Chromium against a live origin: no console errors, CSP enforced (inline script injection blocked), and no linked-window controls or copy in the Browser. |

The e2e harness is dependency-free: it launches your installed Chromium with the remote debugging port,
speaks CDP over Node's built-in `WebSocket`, and fails the process when any assertion or page error appears.

Not covered by automation: real `chrome.notifications` popups, the on-disk `Battery API` values, and
extension-mode launch (blocked by Chrome/Edge 137+, see the note above). Load the extension by hand to
check those.

## Keyboard shortcuts

Every RadonOS shortcut uses one modifier chord: **`Alt` + `Shift`**, plus a key that matches the action
(`F` for Files, `W` for the Browser — "web", `X` closes a window, `S` opens Settings). On a Mac, `Alt`
is the **Option** key. `Alt` + `Shift` is one of Chromium's documented accessibility chords, so it
reaches the page in Chrome, Edge, Firefox and Safari. The letters Chrome and Edge already claim with
`Alt` + `Shift` — `A`, `B`, `I`, `N`, `T` — are skipped, and nothing uses a `Ctrl`, `Alt`-alone,
function or `Windows` key: browsers and operating systems handle those before a page ever sees them.
The default list:

| Shortcut | Action |
| --- | --- |
| **Applications** | |
| `Alt` + `Shift` + `F` | Open Files (or bring its window back) |
| `Alt` + `Shift` + `E` | Open Notepad (editor) |
| `Alt` + `Shift` + `J` | Open Notes (jot) |
| `Alt` + `Shift` + `Enter` | Open Terminal |
| `Alt` + `Shift` + `W` | Open Browser (web) |
| `Alt` + `Shift` + `M` | Open Media |
| `Alt` + `Shift` + `C` | Open Calculator |
| `Alt` + `Shift` + `Y` | Open Calendar (year view) |
| `Alt` + `Shift` + `O` | Open Clock (clOck) |
| `Alt` + `Shift` + `P` | Open System Monitor (performance) |
| `Alt` + `Shift` + `H` | Open Help |
| `Alt` + `Shift` + `S` | Open Settings |
| **Desktop and shell** | |
| `Alt` + `Shift` + `Home` | Applications menu (start menu) |
| `Alt` + `Shift` + `K` | Command bar (search) |
| `Alt` + `Shift` + `?` | Keyboard shortcut card |
| `Alt` + `Shift` + `Q` | Control center (quick settings) |
| `Alt` + `Shift` + `V` | Toggle light / dark theme (invert) |
| `Alt` + `Shift` + `D` | Show desktop |
| `Alt` + `Shift` + `L` | Lock screen |
| `>` on the desktop | Open the command bar, shell-style |
| **Windows** | |
| `Alt` + `Shift` + `X` | Close the focused window |
| `Alt` + `Shift` + `↓` | Minimize the focused window |
| `Alt` + `Shift` + `↑` | Maximize / restore the focused window |
| `Alt` + `Shift` + `` ` `` | Cycle open windows |
| **Window layout** | |
| `Alt` + `Shift` + `←` / `→` | Snap to the left / right half |
| `Alt` + `Shift` + `1`–`4` | Snap to a quadrant (top-left → bottom-right) |
| `Alt` + `Shift` + `5` | Centre the focused window |
| `Alt` + `Shift` + `G` | Cycle tiling layouts (grid) |
| **Browser app** (while its window has focus) | |
| `Alt` + `Shift` + `=` | New tab |
| `Alt` + `Shift` + `-` | Close tab |
| `Alt` + `Shift` + `[` / `]` | Previous / next tab |
| `Alt` + `Shift` + `U` | Focus the address bar (URL) |
| `Alt` + `Shift` + `R` | Reload the page |
| `Alt` + `Shift` + `,` / `.` | Back / forward (`<` / `>`) |
| **Fixed, inside apps** | |
| `Enter` / `Tab` / `↑` `↓` | Terminal: run, complete, history |
| `Ctrl` + `C` | Terminal: cancel the current line |
| `Tab` | Notepad: indent two spaces |
| `Enter` / `Delete` / `Backspace` | Files: open / move to trash / go up |
| `Ctrl` + `A` | Files: select everything |
| `Space` / `Shift` + `←` `→` | Media: play or pause / previous or next track |
| `Esc` | Close menus, dialogs, the command bar and the card |
| `↑` `↓` / `↵` / `Esc` | Start-menu search: move, run, close |
| `↑` `↓` / `Tab` / `↵` / `Esc` | Command bar: move, cycle, run, close |
| **Extension command** | |
| `Alt` + `Shift` + `Z` | Open RadonOS in a new tab (MV3 command; rebindable in the browser's shortcut settings) |

The full list is always one key away: press **`Alt` + `Shift` + `?`** to open the shortcut card, or open
Help or **Settings → About → Keyboard shortcuts**; the card, Help and About all list the fixed in-app keys
too. Shell shortcuts are shown inline on context-menu items, start-menu search results and command-bar
results, and as small key caps on the start-menu tiles; dock icons, desktop icons, window buttons and the
tray and start-menu buttons show theirs in the tooltip. Every binding can be changed in
**Settings → Keyboard**, which writes `settings.keys` (`shared/shortcuts.js`). A rebind is refused when
the browser or system already owns the combination, or when another action uses it. Settings stored by the previous version are upgraded: old
defaults are replaced by the new layout, deliberate custom bindings are kept.

Typing is never stolen. Plain letters, numbers and punctuation in a text field, the Terminal, Notepad or
the Browser address bar only type — even `>` opens the command bar only on the desktop itself. Shell
shortcuts still fire while an app window or field has focus, because each app document is wired to the
same dispatcher; the Browser app handles its own `browser.*` actions first and marks the event as used,
so `Alt` + `Shift` + `-` closes a tab instead of the window. On Windows and Linux an `Alt` + `Shift`
chord never types a character, so shortcuts keep working inside fields. On macOS `Option` + `Shift` +
a letter does type a symbol, so there the shell shortcuts wait while a text field has focus and work
again as soon as focus leaves it.

## Limitations and roadmap

- Pages that send `X-Frame-Options`/CSP `frame-ancestors` (Google, YouTube, GitHub, Spotify, …)
  can only be drawn in a window when those headers never arrive. The extension makes that happen for
  every site: a session-scoped `declarativeNetRequest` rule removes them from sub-frame responses in
  the tabs that show RadonOS (`shared/framePolicy.js`), so pages load in the Browser window itself,
  including links followed inside the frame. The rule is tied to RadonOS tab ids, so ordinary tabs
  keep their clickjacking protection and top-level pages keep their policy. The trade-off is that
  while a RadonOS tab is open, any sub-frame inside it — including nested third-party frames created
  by a loaded page, or app embeds — loses that site's framing protection too; the browser's sandbox
  still stops the frame from navigating the desktop away. It also costs the framed page its own script
  policy, and a site that tries to frame-bust in JavaScript is stopped by the sandbox. The hosted build is only files on a static host and
  cannot strip anything: the browser enforces the block on plain web pages there. For the known
  frame-blocking hosts the Browser shows an in-page notice with **Try to embed anyway** and **Copy
  URL** instead of opening a separate window; other blocking hosts show the browser's refusal inside
  the tab. Install the extension to load those sites in the Browser.
- The Browser's drag-drop responds on RadonOS surfaces (home screen, tab strip, toolbar, blocked panel and the library drawer). A loaded page inside the frame handles its own drops, so drop onto the tab strip or toolbar to hand a link to RadonOS instead. Local `.html` pages are sandboxed without same-origin access, cannot be bookmarked or sent to a real tab, and live only while their tab is open.
- RadonOS deliberately binds nothing the browser keeps for itself: `Ctrl`+`W`/`T`/`N`/`L`/`R`/`F`,
  `Ctrl`+`Tab`, `Ctrl`+`1`–`9`, `F5`/`F11`, `Alt`+`Tab`, `Alt`+`F4` and the Windows keys are handled before
  a page (or an extension) ever sees them, so no handler could take them back. They still do what the
  browser normally does (for example `Ctrl`+`W` closes the RadonOS tab; session restore brings the
  session back). Every RadonOS action lives on `Alt`+`Shift` instead; the Settings recorder refuses the
  browser-owned combinations and the letters Chrome/Edge use for themselves (`Alt`+`Shift`+`A`/`B`/`I`/`N`/`T`).
- `Alt`+`Shift` is also the default keyboard-layout switch on Windows and many Linux desktops. A chord
  with a third key still reaches the page, but if switching layouts gets in the way, change that setting
  in the OS keyboard options (on Windows, Left Alt + Shift switches the input language by default).
- The lock-screen password is a convenience lock, not encryption: it is stored as a salted
  PBKDF2-SHA256 hash in the profile, and it gates the lock screen, but the files behind it stay
  readable to anyone with devtools. Forgetting it means resetting settings from Storage → Cleanup
  (which also clears the password).
- The virtual file system is per browser profile and is not synced anywhere. Export/import in
  Settings → Storage covers settings, folders and text files (binaries stay local).
- `performance.memory` is Chromium-only (and may report coarse values); the widgets degrade gracefully.
- Roadmap ideas: image viewer + PDF app, drag files between Files windows, window tiling shortcuts,
  PWA-style external app windows, a WebDAV/IndexedDB sync bridge, and an app store fed by the registry.
