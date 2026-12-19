import { getSettings, updateSettings, onSettingsChange } from '../../shared/settings.js';
import {
  exportBookmarksHtml, exportBookmarksJson, hostLabel, isHttpUrl, mergeBookmarks,
  normalizeAddress, looksLikeAddress, parseBookmarkFile, parseBookmarkText,
} from '../../shared/browserLinks.js';
import { icon } from '../../shared/icons.js';
import {
  showContextMenu, showModal, promptDialog, toast, escapeHtml, relativeTime, emptyState,
} from '../../shared/ui.js';

const HISTORY_KEY = 'radonos.browser.history';
const CLOSED_KEY = 'radonos.browser.closed';
const HISTORY_LIMIT = 100;
const CLOSED_LIMIT = 12;

function readList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value)
      ? value.filter((entry) => entry && typeof entry.url === 'string' && isHttpUrl(entry.url))
      : [];
  } catch {
    return [];
  }
}

function writeList(key, list, limit) {
  try {
    localStorage.setItem(key, JSON.stringify(list.slice(0, limit)));
  } catch { /* storage may be blocked or full */ }
}

function shortUrl(url) {
  return String(url || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
}

function downloadText(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * The Browser's side drawer: every bookmark and the visit history in one
 * place, with adding, importing (HTML / JSON / text / drop) and exporting.
 */
export function createLibrary({ navigate, openNewTab }) {
  const drawer = document.querySelector('#library');
  const body = document.querySelector('#library-body');
  const foot = document.querySelector('#library-foot');
  const tabsBar = drawer?.querySelector('.drawer-tabs');
  const emptyApi = {
    open() {}, close() {}, toggle() {}, isOpen: () => false, refresh() {},
    addBookmark: async () => null, importBookmarks: async () => ({ added: 0, skipped: 0 }),
    recordVisit() {}, recordClosed() {}, clearHistory() {},
  };
  if (!drawer || !body || !foot) return emptyApi;

  let activeTab = 'bookmarks';
  let lastFocus = null;
  const isOpen = () => !drawer.hidden;

  /* --------------------------------------------------------------- history */
  function recordVisit(url, title) {
    if (!isHttpUrl(url)) return;
    const list = readList(HISTORY_KEY).filter((entry) => entry.url !== url);
    list.unshift({ url, title: title || hostLabel(url), at: Date.now() });
    writeList(HISTORY_KEY, list, HISTORY_LIMIT);
    if (isOpen() && activeTab === 'history') render();
  }

  function recordClosed(url, title) {
    if (!isHttpUrl(url)) return;
    const list = readList(CLOSED_KEY).filter((entry) => entry.url !== url);
    list.unshift({ url, title: title || hostLabel(url), at: Date.now() });
    writeList(CLOSED_KEY, list, CLOSED_LIMIT);
    if (isOpen() && activeTab === 'history') render();
  }

  function clearHistory() {
    writeList(HISTORY_KEY, [], HISTORY_LIMIT);
    if (activeTab === 'history') render();
    toast('History cleared', { type: 'success', iconName: 'trash' });
  }

  function clearClosed() {
    writeList(CLOSED_KEY, [], CLOSED_LIMIT);
    if (activeTab === 'history') render();
  }

  /* ------------------------------------------------------------- bookmarks */
  async function addBookmark() {
    const title = await promptDialog({
      title: 'New bookmark',
      label: 'Name',
      placeholder: 'Favourite site',
      confirmText: 'Next',
      iconName: 'star',
      validate: (value) => (value.length > 60 ? 'Keep it under 60 characters' : null),
    });
    if (!title) return null;
    const raw = await promptDialog({
      title: 'Bookmark address',
      label: 'URL',
      value: 'https://',
      placeholder: 'example.com',
      confirmText: 'Save bookmark',
      iconName: 'link',
      validate: (value) => (looksLikeAddress(value) ? null : 'Enter an address like example.com'),
    });
    if (!raw) return null;
    const url = normalizeAddress(raw);
    if (!url || !isHttpUrl(url)) {
      toast('That is not a web address', { type: 'error', iconName: 'alert' });
      return null;
    }
    const result = mergeBookmarks(getSettings().bookmarks || [], [{ title, url }]);
    if (!result.added) {
      toast('Already bookmarked', { type: 'info', iconName: 'star' });
      return null;
    }
    await updateSettings({ bookmarks: result.bookmarks });
    toast(`Bookmarked ${title}`, { type: 'success', iconName: 'star' });
    return result.bookmarks.find((entry) => entry.title === title) || null;
  }

  async function commitImport(incoming) {
    if (!incoming.length) {
      toast('No bookmarks found in that file or text', { type: 'info', iconName: 'info' });
      return { added: 0, skipped: 0 };
    }
    const result = mergeBookmarks(getSettings().bookmarks || [], incoming);
    if (!result.added) {
      toast('All of those sites are already bookmarked', { type: 'info', iconName: 'star' });
      return result;
    }
    await updateSettings({ bookmarks: result.bookmarks });
    activeTab = 'bookmarks';
    if (isOpen()) render();
    toast(`Imported ${result.added} bookmark${result.added === 1 ? '' : 's'}${result.skipped ? ` · ${result.skipped} skipped` : ''}`, {
      type: 'success',
      iconName: 'check-circle',
    });
    return result;
  }

  async function importBookmarks() {
    const panel = document.createElement('div');
    panel.className = 'lib-import';
    panel.innerHTML = `
      <div class="lib-import-drop" id="lib-import-drop" tabindex="0">
        <span class="lib-import-glyph">${icon('upload', { size: 20 })}</span>
        <span class="lib-import-lead"><b>Drop a bookmarks file here</b> or
          <label class="lib-import-pick">choose a file<input type="file" id="lib-import-file" accept=".html,.htm,.json,.txt" multiple hidden></label>
        </span>
        <span class="ros-hint">Chrome, Edge or Firefox exports, a RadonOS backup, or a link list.</span>
      </div>
      <div class="ros-field">
        <label for="lib-import-text">Or paste links</label>
        <textarea id="lib-import-text" class="ros-input lib-import-text" rows="5" spellcheck="false"
          placeholder="One address per line, or Title | URL&#10;example.com&#10;[Wikipedia](https://wikipedia.org)"></textarea>
      </div>
      <div class="ros-hint" id="lib-import-picked"></div>`;
    const drop = panel.querySelector('#lib-import-drop');
    const fileInput = panel.querySelector('#lib-import-file');
    const textArea = panel.querySelector('#lib-import-text');
    const pickedLabel = panel.querySelector('#lib-import-picked');
    const picked = [];
    let reading = Promise.resolve();
    const readFiles = (files) => {
      reading = reading.then(async () => {
        for (const file of files) {
          try {
            picked.push({ name: file.name, text: await file.text() });
          } catch { /* unreadable file: skip */ }
        }
        pickedLabel.textContent = picked.length
          ? `Ready to import: ${picked.map((item) => item.name).join(', ')}`
          : '';
      });
      return reading;
    };
    fileInput.addEventListener('change', () => { void readFiles([...fileInput.files]); });
    drop.addEventListener('dragover', (event) => {
      event.preventDefault();
      drop.classList.add('over');
    });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (event) => {
      event.preventDefault();
      drop.classList.remove('over');
      if (event.dataTransfer?.files?.length) {
        void readFiles([...event.dataTransfer.files]);
        return;
      }
      const text = event.dataTransfer?.getData('text/plain') || event.dataTransfer?.getData('text/uri-list') || '';
      if (text.trim()) textArea.value = `${textArea.value}${textArea.value.trim() ? '\n' : ''}${text.trim()}`;
    });

    const action = await showModal({
      title: 'Import bookmarks',
      subtitle: 'Add sites from a file or pasted links',
      iconName: 'upload',
      width: 500,
      body: panel,
      actions: [
        { label: 'Cancel', value: null, variant: 'ghost' },
        { label: 'Import', value: 'import', variant: 'primary', iconName: 'check' },
      ],
    });
    if (action !== 'import') return { added: 0, skipped: 0 };
    await reading;
    const incoming = [];
    for (const item of picked) incoming.push(...parseBookmarkFile(item.name, item.text));
    if (textArea.value.trim()) incoming.push(...parseBookmarkText(textArea.value));
    return commitImport(incoming);
  }

  async function removeBookmark(id) {
    const current = getSettings().bookmarks || [];
    const index = current.findIndex((bookmark) => bookmark.id === id);
    const removed = current[index];
    const next = current.filter((bookmark) => bookmark.id !== id);
    await updateSettings({ bookmarks: next });
    toast(removed ? `Removed ${removed.title || hostLabel(removed.url)}` : 'Bookmark removed', {
      iconName: 'star',
      action: removed ? {
        label: 'Undo',
        run: async () => {
          const list = [...(getSettings().bookmarks || [])];
          if (list.some((bookmark) => bookmark.id === removed.id)) return;
          list.splice(Math.max(0, Math.min(index, list.length)), 0, removed);
          await updateSettings({ bookmarks: list });
          toast('Bookmark restored', { type: 'success' });
        },
      } : null,
    });
  }

  function exportMenu(anchor) {
    const bookmarks = getSettings().bookmarks || [];
    if (!bookmarks.length) {
      toast('No bookmarks to export yet', { type: 'info', iconName: 'star' });
      return;
    }
    const rect = anchor.getBoundingClientRect();
    showContextMenu([
      {
        label: 'Export as HTML (browsers)',
        iconName: 'download',
        action: () => {
          downloadText('radonos-bookmarks.html', exportBookmarksHtml(bookmarks), 'text/html');
          toast(`Exported ${bookmarks.length} bookmark${bookmarks.length === 1 ? '' : 's'} as HTML`, { type: 'success', iconName: 'download' });
        },
      },
      {
        label: 'Export as JSON (RadonOS)',
        iconName: 'download',
        action: () => {
          downloadText('radonos-bookmarks.json', exportBookmarksJson(bookmarks), 'application/json');
          toast(`Exported ${bookmarks.length} bookmark${bookmarks.length === 1 ? '' : 's'} as JSON`, { type: 'success', iconName: 'download' });
        },
      },
    ], rect.left, rect.bottom + 4);
  }

  /* --------------------------------------------------------------- render */
  function bookmarkRow(bookmark, index) {
    return `
      <div class="lib-row">
        <button type="button" class="lib-open" data-open-bookmark="${index}" title="${escapeHtml(bookmark.url)}">
          <span class="lib-icon">${icon('star', { size: 14 })}</span>
          <span class="lib-text">
            <span class="lib-title">${escapeHtml(bookmark.title)}</span>
            <span class="lib-url">${escapeHtml(shortUrl(bookmark.url))}</span>
          </span>
        </button>
        <button type="button" class="lib-row-btn" data-remove-bookmark="${escapeHtml(bookmark.id)}"
          title="Remove bookmark" aria-label="Remove ${escapeHtml(bookmark.title)}">${icon('close', { size: 12 })}</button>
      </div>`;
  }

  function historyRow(entry, index, action) {
    return `
      <div class="lib-row">
        <button type="button" class="lib-open" data-${action === 'reopen' ? 'reopen' : 'history'}-url="${index}" title="${escapeHtml(entry.url)}">
          <span class="lib-icon">${icon(action === 'reopen' ? 'rotate-ccw' : 'clock', { size: 14 })}</span>
          <span class="lib-text">
            <span class="lib-title">${escapeHtml(entry.title || hostLabel(entry.url))}</span>
            <span class="lib-url">${escapeHtml(shortUrl(entry.url))} · ${escapeHtml(relativeTime(entry.at))}</span>
          </span>
        </button>
        ${action === 'closed'
    ? `<button type="button" class="lib-row-btn" data-drop-closed="${escapeHtml(entry.url)}" title="Remove from list" aria-label="Remove from recently closed">${icon('close', { size: 12 })}</button>`
    : ''}
      </div>`;
  }

  function renderBookmarks() {
    const bookmarks = getSettings().bookmarks || [];
    body.innerHTML = bookmarks.length
      ? `<div class="lib-section-head"><span>Saved sites</span><span class="lib-count">${bookmarks.length}</span></div>
         <div class="lib-list">${bookmarks.map(bookmarkRow).join('')}</div>`
      : emptyState(
        'star',
        'No bookmarks yet',
        'Save a page with the star, or add a site below.',
        '<button type="button" class="ros-btn sm" data-lib-empty="add">Add bookmark</button>'
        + '<button type="button" class="ros-btn sm ghost" data-lib-empty="import">Import</button>',
      );
    foot.innerHTML = `
      <button type="button" class="ros-btn sm ghost" data-lib-action="import">${icon('upload', { size: 14 })} Import</button>
      <button type="button" class="ros-btn sm ghost" data-lib-action="export">${icon('download', { size: 14 })} Export</button>
      <span class="ros-spacer"></span>
      <button type="button" class="ros-btn sm primary" data-lib-action="add">${icon('plus', { size: 14 })} Add bookmark</button>`;
  }

  function renderHistory() {
    const history = readList(HISTORY_KEY);
    const closed = readList(CLOSED_KEY);
    let html = '';
    if (closed.length) {
      html += `<div class="lib-section-head"><span>Recently closed</span><button type="button" class="lib-link-btn" data-lib-action="clear-closed">Clear</button></div>
        <div class="lib-list">${closed.map((entry, index) => historyRow(entry, index, 'reopen')).join('')}</div>`;
    }
    html += history.length
      ? `<div class="lib-section-head"><span>Recent history</span><span class="lib-count">${history.length}</span></div>
         <div class="lib-list">${history.map((entry, index) => historyRow(entry, index, 'history')).join('')}</div>`
      : emptyState('clock', 'No history yet', 'Pages you open in this Browser show up here.');
    body.innerHTML = html;
    foot.innerHTML = `
      <button type="button" class="ros-btn sm ghost" data-lib-action="clear-history" ${history.length ? '' : 'disabled'}>${icon('trash', { size: 14 })} Clear history</button>
      <span class="ros-spacer"></span>
      <span class="lib-foot-note">${history.length} visited</span>`;
  }

  function render() {
    tabsBar?.querySelectorAll('[data-lib-tab]').forEach((button) => {
      const active = button.dataset.libTab === activeTab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
    if (activeTab === 'history') renderHistory();
    else renderBookmarks();
    body.scrollTop = 0;
  }

  /* --------------------------------------------------------------- wiring */
  function open(which = activeTab) {
    if (which === 'bookmarks' || which === 'history') activeTab = which;
    lastFocus = document.activeElement;
    render();
    drawer.hidden = false;
    drawer.querySelector('#library-close')?.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen()) return;
    drawer.hidden = true;
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus({ preventScroll: true }); } catch { /* element is gone */ }
    }
  }

  function toggle(which = activeTab) {
    if (isOpen() && (!which || which === activeTab)) close();
    else open(which);
  }

  tabsBar?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-lib-tab]');
    if (!button) return;
    activeTab = button.dataset.libTab === 'history' ? 'history' : 'bookmarks';
    render();
  });

  drawer.querySelector('#library-close')?.addEventListener('click', close);

  body.addEventListener('click', (event) => {
    const bookmarkButton = event.target.closest('[data-open-bookmark]');
    if (bookmarkButton) {
      const bookmark = (getSettings().bookmarks || [])[Number(bookmarkButton.dataset.openBookmark)];
      if (!bookmark) return;
      close();
      if (event.ctrlKey || event.metaKey) openNewTab(bookmark.url);
      else navigate(bookmark.url);
      return;
    }
    const removeButton = event.target.closest('[data-remove-bookmark]');
    if (removeButton) {
      void removeBookmark(removeButton.dataset.removeBookmark);
      return;
    }
    const emptyAction = event.target.closest('[data-lib-empty]');
    if (emptyAction) {
      if (emptyAction.dataset.libEmpty === 'add') void addBookmark();
      else void importBookmarks();
      return;
    }
    const historyButton = event.target.closest('[data-history-url]');
    if (historyButton) {
      const entry = readList(HISTORY_KEY)[Number(historyButton.dataset.historyUrl)];
      if (!entry) return;
      close();
      if (event.ctrlKey || event.metaKey) openNewTab(entry.url);
      else navigate(entry.url);
      return;
    }
    const reopenButton = event.target.closest('[data-reopen-url]');
    if (reopenButton) {
      const entry = readList(CLOSED_KEY)[Number(reopenButton.dataset.reopenUrl)];
      if (!entry) return;
      writeList(CLOSED_KEY, readList(CLOSED_KEY).filter((item) => item.url !== entry.url), CLOSED_LIMIT);
      close();
      openNewTab(entry.url);
      return;
    }
    const dropClosed = event.target.closest('[data-drop-closed]');
    if (dropClosed) {
      writeList(CLOSED_KEY, readList(CLOSED_KEY).filter((item) => item.url !== dropClosed.dataset.dropClosed), CLOSED_LIMIT);
      render();
    }
  });

  foot.addEventListener('click', (event) => {
    const action = event.target.closest('[data-lib-action]');
    if (!action) return;
    switch (action.dataset.libAction) {
      case 'import': void importBookmarks(); break;
      case 'export': exportMenu(action); break;
      case 'add': void addBookmark(); break;
      case 'clear-history': clearHistory(); break;
      case 'clear-closed': clearClosed(); break;
      default: break;
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen() || event.defaultPrevented) return;
    event.preventDefault();
    close();
  });

  void onSettingsChange(() => {
    if (isOpen()) render();
  });

  return {
    open, close, toggle, isOpen, refresh: render,
    addBookmark, importBookmarks, commitImport,
    recordVisit, recordClosed, clearHistory,
    get history() { return readList(HISTORY_KEY); },
    get closed() { return readList(CLOSED_KEY); },
  };
}
