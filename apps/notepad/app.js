import { icon } from '../../shared/icons.js';
import * as FS from '../../shared/fs.js';
import { loadSettings } from '../../shared/settings.js';
import { initTheme } from '../../shared/theme.js';
import { showModal, promptDialog, toast, paintIcons, escapeHtml, formatBytes, formatDate, emptyState, openApp } from '../../shared/ui.js';

const $ = (selector) => document.querySelector(selector);

const editor = $('#editor');
const filename = $('#filename');
const emptyPanel = $('#editor-empty');
const state = { nodeId: null, parentId: null, path: null, dirty: false };

function syncEmpty() {
  emptyPanel.hidden = editor.value.trim().length > 0 || document.activeElement === editor;
}

/* ---------------------------------------------------------------- status */
function updateStats() {
  const text = editor.value;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  $('#stat-stats').textContent = `${text.length} chars · ${words} words · ${text.split('\n').length} lines`;
  $('#stat-path').textContent = state.path || 'Not saved yet';
  const badge = $('#stat-state');
  badge.textContent = state.dirty ? 'Unsaved changes' : (state.nodeId ? 'Saved' : 'Draft');
  badge.className = state.dirty ? 'dirty' : (state.nodeId ? 'saved' : '');
  document.title = `${state.dirty ? '• ' : ''}${filename.value || 'Untitled'} — Notepad`;
  syncEmpty();
}

function markDirty() {
  if (state.dirty) return;
  state.dirty = true;
  updateStats();
}

/* ------------------------------------------------------------ file open */
async function openFromNode(node) {
  const text = await FS.readText(node.id);
  editor.value = text ?? '';
  state.nodeId = node.id;
  state.parentId = node.parentId;
  state.path = await FS.pathString(node.id);
  filename.value = node.name;
  state.dirty = false;
  updateStats();
}

async function openFromPath(path) {
  const node = await FS.resolvePath(path);
  if (!node || node.kind !== 'file') {
    toast(`Could not find ${path}`, { type: 'error', title: 'Open failed' });
    return false;
  }
  await openFromNode(node);
  return true;
}

async function openDialog() {
  const nodes = (await FS.allNodes())
    .filter((node) => node.kind === 'file' && FS.kindForMime(node.mime) === 'text')
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const body = document.createElement('div');
  body.innerHTML = `
    <div class="search-shell pick-search">
      <span data-icon="search" data-size="15"></span>
      <input id="pick-search" placeholder="Filter files" autocomplete="off" aria-label="Filter files" data-escape-clear>
      <button class="search-clear" id="pick-clear" type="button" title="Clear" aria-label="Clear search" hidden><span data-icon="close" data-size="14"></span></button>
    </div>
    <div class="file-pick-list" id="pick-list"></div>`;

  const list = body.querySelector('#pick-list');
  const pickInput = body.querySelector('#pick-search');
  const pickClear = body.querySelector('#pick-clear');
  const paint = async (query = '') => {
    const needle = query.trim().toLowerCase();
    const filtered = nodes.filter((node) => node.name.toLowerCase().includes(needle));
    pickClear.hidden = !query;
    if (!filtered.length) {
      list.innerHTML = needle
        ? emptyState('search', 'No matching files', 'Try another name.')
        : emptyState('file-text', 'No text files yet', 'Create one in Notepad or Files.');
      return;
    }
    const rows = await Promise.all(filtered.slice(0, 60).map(async (node) => ({
      node,
      path: await FS.pathString(node.id),
    })));
    list.innerHTML = rows.map(({ node, path }) => `
      <button class="file-pick" data-id="${node.id}">
        <span class="file-icon">${icon('file-text', { size: 15 })}</span>
        <span class="file-pick-text">
          <span class="file-pick-name">${escapeHtml(node.name)}</span>
          <span class="file-pick-path">${escapeHtml(path)} · ${formatBytes(node.size || 0)} · ${formatDate(node.updatedAt)}</span>
        </span>
      </button>`).join('');
    list.querySelectorAll('[data-id]').forEach((button) => {
      button.addEventListener('click', async () => {
        const node = nodes.find((item) => item.id === button.dataset.id);
        await openFromNode(node);
        body.dispatchEvent(new CustomEvent('ros-modal-close', { bubbles: true, detail: null }));
        toast(`Opened ${node.name}`, { type: 'success' });
      });
    });
  };
  await paint();

  paintIcons(body);
  const modal = showModal({
    title: 'Open from RadonOS',
    subtitle: `${nodes.length} text file${nodes.length === 1 ? '' : 's'} in the virtual file system`,
    iconName: 'folder',
    width: 540,
    body,
    actions: [{ label: 'Cancel', value: null, variant: 'ghost' }],
  });
  pickInput.addEventListener('input', (event) => paint(event.target.value));
  pickInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !pickInput.value) return;
    event.preventDefault();
    event.stopPropagation();
    pickInput.value = '';
    void paint('');
  });
  pickClear.addEventListener('click', () => {
    pickInput.value = '';
    void paint('');
    pickInput.focus();
  });
  setTimeout(() => pickInput.focus(), 60);
  return modal;
}

/* ------------------------------------------------------------ file save */
async function saveAs() {
  const suggested = filename.value.trim() || 'Untitled.txt';
  const name = await promptDialog({
    title: 'Save as',
    label: 'File name',
    value: suggested,
    confirmText: 'Save to Documents',
    iconName: 'save',
  });
  if (!name) return false;

  const settings = await loadSettings();
  const documents = await FS.resolvePath('/Documents');
  const target = documents || await FS.get(FS.ROOT_ID);
  const existing = await FS.byName(target.id, name);
  const node = await FS.writeText({
    id: existing?.id,
    parentId: target.id,
    name,
    content: editor.value,
  });
  state.nodeId = node.id;
  state.parentId = node.parentId;
  state.path = await FS.pathString(node.id);
  filename.value = node.name;
  state.dirty = false;
  updateStats();
  toast(`Saved to ${state.path}`, { type: 'success', title: node.name });
  void settings;
  return true;
}

async function save() {
  if (!state.nodeId) return saveAs();
  const name = filename.value.trim() || 'Untitled.txt';
  try {
    const node = await FS.writeText({ id: state.nodeId, name, content: editor.value });
    state.path = await FS.pathString(node.id);
    state.dirty = false;
    updateStats();
    toast(`Saved ${node.name}`, { type: 'success', iconName: 'save', timeout: 1800 });
    return true;
  } catch (err) {
    toast(err.message, { type: 'error', title: 'Save failed' });
    return false;
  }
}

async function download() {
  const name = filename.value.trim() || 'Untitled.txt';
  const blob = new Blob([editor.value], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
  toast(`Downloaded ${name}`, { type: 'success', iconName: 'download' });
}

function newDocument() {
  editor.value = '';
  state.nodeId = null;
  state.parentId = null;
  state.path = null;
  state.dirty = false;
  filename.value = '';
  updateStats();
  editor.focus();
}

/* ---------------------------------------------------------------- wiring */
editor.addEventListener('input', () => {
  markDirty();
  syncEmpty();
});
editor.addEventListener('focus', syncEmpty);
editor.addEventListener('blur', syncEmpty);
$('#empty-start').addEventListener('click', () => editor.focus());
$('#empty-open').addEventListener('click', () => void openDialog());
editor.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const { selectionStart, selectionEnd, value } = editor;
  editor.value = `${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`;
  editor.selectionStart = editor.selectionEnd = selectionStart + 2;
  markDirty();
});

// Save, Open and New stay on their toolbar buttons: Ctrl+S / Ctrl+O / Ctrl+N
// belong to the browser itself, so they never reach this page.

$('#new').addEventListener('click', newDocument);
$('#open').addEventListener('click', () => void openDialog());
$('#save').addEventListener('click', () => void save());
$('#save-as').addEventListener('click', () => void saveAs());
$('#download').addEventListener('click', () => void download());
$('#reveal').addEventListener('click', () => {
  if (!state.path) {
    toast('Save the file first', { type: 'info' });
    return;
  }
  const folder = state.path.slice(0, state.path.lastIndexOf('/')) || '/';
  openApp('explorer', { path: folder });
});

$('#wrap').addEventListener('click', (event) => {
  const wrapped = editor.classList.toggle('wrap');
  event.currentTarget.classList.toggle('active', wrapped);
  event.currentTarget.setAttribute('aria-pressed', String(wrapped));
});

$('#font').addEventListener('click', (event) => {
  const serif = editor.classList.toggle('serif');
  event.currentTarget.classList.toggle('active', serif);
  event.currentTarget.setAttribute('aria-pressed', String(serif));
});

filename.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    void save();
  }
});

/* ----------------------------------------------------------------- boot */
(async () => {
  await loadSettings();
  await initTheme();
  await FS.ready();
  paintIcons();

  const path = new URLSearchParams(location.search).get('path');
  if (path && await openFromPath(path)) {
    toast(`Opened ${path}`, { iconName: 'file-text', timeout: 1800 });
  } else {
    editor.value = '';
    updateStats();
  }
})();
