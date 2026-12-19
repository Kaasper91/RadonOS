/**
 * The single source of truth for every RadonOS keyboard shortcut.
 *
 * One modifier chord (`Alt+Shift`) for every action, with a key that matches
 * the action: F for Files, W for the Browser ("web"), X closes a window, and
 * so on. `Alt` + `Shift` is one of Chromium's own accessibility chords, and it
 * reaches the page in Chrome, Edge, Firefox and Safari. Letters that Chrome or
 * Edge already claim with `Alt+Shift` (A, B, I, N, T) and the browser/OS keys
 * on Ctrl, Alt and F-keys are never used.
 *
 * The registry drives the shell dispatcher (newtab/keys.js), the Settings
 * rebinding UI, the Help app, the shortcut card (Alt+Shift+?) and every hint
 * painted on a button or menu item.
 */
import { getSettings, updateSettings } from './settings.js';

export const IS_MAC = typeof navigator !== 'undefined'
  && /Mac|iPhone|iPad|iPod/i.test(`${navigator.platform || ''} ${navigator.userAgent || ''}`);

export const SHORTCUT_GROUPS = [
  { id: 'apps', label: 'Applications', note: 'Open an app, or bring its window back to the front.' },
  { id: 'system', label: 'Desktop and shell', note: 'Menus, search, appearance and session.' },
  { id: 'windows', label: 'Windows', note: 'Act on the focused window.' },
  { id: 'layout', label: 'Window layout', note: 'Maximise, snap and tile the focused window.' },
  { id: 'browser', label: 'Browser app', note: 'Tabs and navigation while the Browser window has focus.' },
];

/**
 * Keys that belong to an app while it has focus rather than to the shell.
 * Shown read-only in the shortcut card, Help and Settings → About, and never
 * rebound here. Plain typing in a text field or the Terminal is not a shortcut.
 */
export const LOCAL_KEYS = [
  { label: 'Terminal: run / complete', keys: 'Enter / Tab' },
  { label: 'Terminal: history', keys: '↑ / ↓' },
  { label: 'Terminal: cancel line', keys: 'Ctrl+C' },
  { label: 'Notepad: indent', keys: 'Tab' },
  { label: 'Files: open / go up', keys: 'Enter / Backspace' },
  { label: 'Files: trash / select all', keys: 'Delete / Ctrl+A' },
  { label: 'Media: play / pause', keys: 'Space' },
  { label: 'Media: previous / next', keys: 'Shift+← / Shift+→' },
  { label: 'Menus, dialogs, cards: close', keys: 'Esc' },
];

/**
 * Every rebindable action. `app.*` ids map straight to an app in the registry,
 * `browser.*` ids are handled inside the Browser app itself, and the shell
 * handles the rest.
 */
export const SHORTCUT_ACTIONS = [
  // Applications — open, or focus the existing window.
  { id: 'app.explorer', label: 'Files', group: 'apps', default: 'Alt+Shift+F' },
  { id: 'app.notepad', label: 'Notepad', group: 'apps', default: 'Alt+Shift+E' },
  { id: 'app.notes', label: 'Notes', group: 'apps', default: 'Alt+Shift+J' },
  { id: 'app.terminal', label: 'Terminal', group: 'apps', default: 'Alt+Shift+Enter' },
  { id: 'app.browser', label: 'Browser', group: 'apps', default: 'Alt+Shift+W' },
  { id: 'app.media', label: 'Media', group: 'apps', default: 'Alt+Shift+M' },
  { id: 'app.calculator', label: 'Calculator', group: 'apps', default: 'Alt+Shift+C' },
  { id: 'app.calendar', label: 'Calendar', group: 'apps', default: 'Alt+Shift+Y' },
  { id: 'app.clock', label: 'Clock', group: 'apps', default: 'Alt+Shift+O' },
  { id: 'app.monitor', label: 'System Monitor', group: 'apps', default: 'Alt+Shift+P' },
  { id: 'app.help', label: 'Help', group: 'apps', default: 'Alt+Shift+H' },
  { id: 'app.settings', label: 'Settings', group: 'apps', default: 'Alt+Shift+S' },

  // Desktop and shell.
  { id: 'system.launcher', label: 'Applications menu', group: 'system', default: 'Alt+Shift+Home' },
  { id: 'system.command', label: 'Command bar (search)', group: 'system', default: 'Alt+Shift+K' },
  { id: 'system.overview', label: 'Keyboard shortcuts', group: 'system', default: 'Alt+Shift+/' },
  { id: 'system.control', label: 'Control center', group: 'system', default: 'Alt+Shift+Q' },
  { id: 'system.theme', label: 'Toggle light / dark theme', group: 'system', default: 'Alt+Shift+V' },
  { id: 'system.desktop', label: 'Show desktop', group: 'system', default: 'Alt+Shift+D' },
  { id: 'system.lock', label: 'Lock screen', group: 'system', default: 'Alt+Shift+L' },

  // Windows.
  { id: 'window.close', label: 'Close window', group: 'windows', default: 'Alt+Shift+X' },
  { id: 'window.minimize', label: 'Minimize window', group: 'windows', default: 'Alt+Shift+ArrowDown' },
  { id: 'window.maximize', label: 'Maximize / restore window', group: 'windows', default: 'Alt+Shift+ArrowUp' },
  { id: 'window.cycle', label: 'Cycle open windows', group: 'windows', default: 'Alt+Shift+`' },

  // Window layout.
  { id: 'layout.left', label: 'Snap left half', group: 'layout', default: 'Alt+Shift+ArrowLeft' },
  { id: 'layout.right', label: 'Snap right half', group: 'layout', default: 'Alt+Shift+ArrowRight' },
  { id: 'layout.quadrant', label: 'Snap to quadrant', group: 'layout', default: 'Alt+Shift+1', rangeEnd: '4' },
  { id: 'layout.centre', label: 'Centre window', group: 'layout', default: 'Alt+Shift+5' },
  { id: 'layout.cycleTiles', label: 'Cycle tiling layouts', group: 'layout', default: 'Alt+Shift+G' },

  // Browser app.
  { id: 'browser.newTab', label: 'New tab', group: 'browser', default: 'Alt+Shift+=' },
  { id: 'browser.closeTab', label: 'Close tab', group: 'browser', default: 'Alt+Shift+-' },
  { id: 'browser.tabPrev', label: 'Previous tab', group: 'browser', default: 'Alt+Shift+[' },
  { id: 'browser.tabNext', label: 'Next tab', group: 'browser', default: 'Alt+Shift+]' },
  { id: 'browser.address', label: 'Focus address bar', group: 'browser', default: 'Alt+Shift+U' },
  { id: 'browser.reload', label: 'Reload page', group: 'browser', default: 'Alt+Shift+R' },
  { id: 'browser.back', label: 'Back', group: 'browser', default: 'Alt+Shift+,' },
  { id: 'browser.forward', label: 'Forward', group: 'browser', default: 'Alt+Shift+.' },
];

const ACTION_MAP = new Map(SHORTCUT_ACTIONS.map((action) => [action.id, action]));
const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];

const CODE_KEYS = {
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Tab: 'Tab', Backspace: 'Backspace',
  Delete: 'Delete', Escape: 'Escape', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert',
};

/** The defaults the old shortcut map shipped with, used to upgrade stored settings. */
const LEGACY_DEFAULTS = {
  'window.cycle': 'Alt+Shift+`',
  'window.minimize': 'Alt+Shift+M',
  'window.close': 'Alt+Shift+Q',
  'layout.maximize': 'Alt+Shift+Up',
  'layout.left': 'Alt+Shift+Left',
  'layout.right': 'Alt+Shift+Right',
  'layout.quadrant': 'Alt+Shift+1',
  'layout.centre': 'Alt+Shift+5',
  'layout.cycleTiles': 'Alt+Shift+Y',
  'system.launcher': 'Alt+Shift+Space',
  'system.command': 'Alt+Shift+K',
  'system.files': 'Alt+Shift+E',
  'system.terminal': 'Alt+Shift+Enter',
  'system.settings': 'Alt+Shift+S',
  'system.lock': 'Alt+Shift+L',
  'browser.newTab': 'Alt+Shift+T',
  'browser.closeTab': 'Alt+Shift+W',
  'browser.address': 'Alt+Shift+A',
  'browser.reload': 'Alt+Shift+R',
  'browser.back': 'Alt+Shift+ArrowLeft',
  'browser.forward': 'Alt+Shift+ArrowRight',
  'browser.tab': 'Alt+Shift+Digit',
};

/** Old action ids whose meaning moved to a new id; a deliberate custom binding follows. */
const LEGACY_ALIASES = {
  'system.files': 'app.explorer',
  'system.terminal': 'app.terminal',
  'system.settings': 'app.settings',
};

export function defaultKeys() {
  const keys = {};
  for (const action of SHORTCUT_ACTIONS) keys[action.id] = action.default;
  return keys;
}

/**
 * Stored keys merged over the defaults.
 *
 * Values that still equal an old default are dropped, so somebody who pressed
 * "Reset all" on the previous version gets the fresh, conflict-free layout
 * instead of a stored copy of the old one. Deliberate custom bindings stay.
 */
export function getKeys() {
  const keys = defaultKeys();
  const stored = getSettings().keys;
  if (!stored || typeof stored !== 'object') return keys;
  const carried = new Set();
  for (const [id, combo] of Object.entries(stored)) {
    if (typeof combo !== 'string' || !ACTION_MAP.has(id)) continue;
    if (LEGACY_DEFAULTS[id] && LEGACY_DEFAULTS[id] === combo) continue;
    keys[id] = combo;
    carried.add(id);
  }
  for (const [oldId, newId] of Object.entries(LEGACY_ALIASES)) {
    const combo = stored[oldId];
    if (typeof combo !== 'string' || LEGACY_DEFAULTS[oldId] === combo) continue;
    if (!Object.prototype.hasOwnProperty.call(stored, newId) && !carried.has(newId)) keys[newId] = combo;
  }
  return keys;
}

export function keysFor(actionId) {
  return getKeys()[actionId] || '';
}

export function comboFor(actionId) {
  const combo = keysFor(actionId);
  if (!combo) return '';
  const action = ACTION_MAP.get(actionId);
  const text = describe(combo);
  return rangeDigits(combo, action) ? `${text}…${action.rangeEnd}` : text;
}

export function parseCombo(combo) {
  if (!combo || typeof combo !== 'string') return [];
  return combo.split('+').map((part) => part.trim()).filter(Boolean);
}

const DISPLAY_KEYS = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

/** Shifted keys are stored logically (`/`), shown as what the key actually types (`?`). */
function displayKey(key, hasShift) {
  if (hasShift) {
    if (key === '/') return '?';
    if (key === ',') return '<';
    if (key === '.') return '>';
  }
  return DISPLAY_KEYS[key] || key;
}

/** Human-readable combo, e.g. `Alt+Shift+/` → `Alt+Shift+?`. */
export function describe(combo) {
  const parts = parseCombo(combo);
  if (!parts.length) return '';
  const hasShift = parts.includes('Shift');
  return parts.map((part) => (MODIFIERS.includes(part) ? part : displayKey(part, hasShift))).join('+');
}

/** Just the key part of a combo, display-ready (`?`, `F`, `Enter`). */
export function keyLabel(combo) {
  const parts = parseCombo(combo);
  if (!parts.length) return '';
  return displayKey(parts[parts.length - 1], parts.includes('Shift'));
}

/**
 * Actions such as "snap to quadrant" own a small digit range: Alt+Shift+1…4.
 * Returns the modifier prefix and bounds when the bound combo ends in a digit
 * that the range covers, otherwise `null` (a custom non-digit binding stays single).
 */
function rangeDigits(combo, action) {
  if (!action?.rangeEnd) return null;
  const parts = parseCombo(combo);
  const last = parts[parts.length - 1];
  if (!last || !/^[1-9]$/.test(last)) return null;
  const start = Number(last);
  const end = Number(action.rangeEnd);
  if (end < start) return null;
  return { prefix: parts.slice(0, -1), start, end };
}

/** Every concrete combo an action answers to (one, or a digit range). */
function effectiveCombos(combo, action) {
  const range = rangeDigits(combo, action);
  if (!range) return combo ? [combo] : [];
  const combos = [];
  for (let digit = range.start; digit <= range.end; digit += 1) {
    combos.push([...range.prefix, String(digit)].join('+'));
  }
  return combos;
}

/** The full label for an action, including a range suffix for the quadrant action. */
export function comboLabel(actionId) {
  return comboFor(actionId) || 'Unbound';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

/** `<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>` for a combo. */
export function kbdHtml(combo, rangeEnd = '') {
  const parts = describe(combo).split('+');
  if (!parts.length || !parts[0]) return '';
  return parts.map((part, index) => `<kbd>${escapeHtml(part)}${index === parts.length - 1 && rangeEnd ? `…${escapeHtml(rangeEnd)}` : ''}</kbd>`).join('+');
}

/** `<kbd>` markup for an action id, or "Unbound". */
export function comboHtml(actionId) {
  const combo = keysFor(actionId);
  if (!combo) return '<span class="shortcut-unbound">Unbound</span>';
  const action = ACTION_MAP.get(actionId);
  return kbdHtml(combo, rangeDigits(combo, action) ? action.rangeEnd : '');
}

/**
 * Translate a keyboard event into a stored combo (`Alt+Shift+K`), or `null`.
 *
 * Uses `event.code` for letters, digits and punctuation so the shortcut works
 * on layouts where Shift changes the character (`/` becomes `?`, `,` becomes
 * `<`, `=` becomes `+`). At least one non-Shift modifier is required.
 */
export function comboFromEvent(event) {
  const parts = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Meta');
  if (!parts.some((part) => part !== 'Shift')) return null;
  const code = event.code || '';
  let key = '';
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code;
  else if (CODE_KEYS[code]) key = CODE_KEYS[code];
  else if (event.key && event.key.length === 1) key = event.key.toUpperCase();
  if (!key) return null;
  return [...parts, key].join('+');
}

function matchesActionCombo(combo, action, event) {
  if (!combo) return false;
  const range = rangeDigits(combo, action);
  if (!range) return matches(combo, event);
  for (let digit = range.start; digit <= range.end; digit += 1) {
    if (matches([...range.prefix, String(digit)].join('+'), event)) return true;
  }
  return false;
}

/** Does a keyboard event match a specific action (including its digit range)? */
export function comboMatchesAction(actionId, event) {
  const action = ACTION_MAP.get(actionId);
  if (!action) return false;
  return matchesActionCombo(keysFor(actionId), action, event);
}

/** The stored action id a keyboard event matches, or `null`. Pass a prefix to limit the lookup. */
export function actionForEvent(event, prefix = '') {
  const keys = getKeys();
  for (const action of SHORTCUT_ACTIONS) {
    if (prefix && !action.id.startsWith(prefix)) continue;
    if (matchesActionCombo(keys[action.id], action, event)) return action.id;
  }
  return null;
}

/** Does a keyboard event match a stored combo? */
export function matches(combo, event) {
  if (!combo) return false;
  const parts = parseCombo(combo);
  if (!parts.length) return false;
  const wantCtrl = parts.includes('Ctrl');
  const wantAlt = parts.includes('Alt');
  const wantShift = parts.includes('Shift');
  const wantMeta = parts.includes('Meta');
  if (Boolean(event.ctrlKey) !== wantCtrl) return false;
  if (Boolean(event.altKey) !== wantAlt) return false;
  if (Boolean(event.shiftKey) !== wantShift) return false;
  if (Boolean(event.metaKey) !== wantMeta) return false;
  const plain = parts.filter((part) => !MODIFIERS.includes(part)).join('+');
  if (!plain) return false;
  const code = event.code || '';
  if (/^[A-Z]$/.test(plain) && plain === (code.startsWith('Key') ? code.slice(3) : '')) return true;
  if (/^[0-9]+$/.test(plain) && plain === (code.startsWith('Digit') ? code.slice(5) : '')) return true;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(plain) && plain === code) return true;
  for (const [codeName, key] of Object.entries(CODE_KEYS)) {
    if (plain === key && (code === codeName || (key === 'Enter' && code === 'NumpadEnter'))) return true;
  }
  const eventKey = event.key || '';
  return plain === eventKey || plain === eventKey.toUpperCase();
}

/** Another action already using `combo`, including digit ranges such as 1…4. */
export function conflictingAction(actionId, combo) {
  const keys = getKeys();
  const wanted = new Set(effectiveCombos(combo, ACTION_MAP.get(actionId)).map(describe));
  if (!wanted.size) return null;
  for (const action of SHORTCUT_ACTIONS) {
    if (action.id === actionId || !keys[action.id]) continue;
    if (effectiveCombos(keys[action.id], action).some((candidate) => wanted.has(describe(candidate)))) return action;
  }
  return null;
}

/**
 * Why a combo is a bad idea, or `''` when it is free to use.
 *
 * Covers the keys browsers and operating systems claim before a page ever
 * sees them (so `preventDefault` cannot help) plus the `Alt+Shift` letters
 * Chrome and Edge use for their own toolbar. The fixed `Alt+Shift` defaults
 * never touch any of these.
 */
export function reservedReason(combo) {
  const parts = parseCombo(combo);
  if (!parts.length) return '';
  const mods = parts.filter((part) => MODIFIERS.includes(part));
  const key = parts.filter((part) => !MODIFIERS.includes(part)).join('+');
  if (!key) return 'Add a key to the modifiers.';
  const hasCtrl = mods.includes('Ctrl');
  const hasAlt = mods.includes('Alt');
  const hasShift = mods.includes('Shift');
  if (mods.includes('Meta')) return 'Windows and Command belong to the system.';
  if (!hasCtrl && !hasAlt && /^F([1-9]|1[0-2])$/.test(key)) return 'Function keys belong to the browser.';
  if (!hasCtrl && !hasAlt) return 'Shift alone would fire while you type. Add Alt or Ctrl.';

  if (hasAlt && !hasCtrl) {
    const normalized = [...MODIFIERS.filter((mod) => mods.includes(mod)), key].join('+');
    if (normalized === 'Alt+Tab' || normalized === 'Alt+Shift+Tab') return 'Used by Windows to switch apps.';
    if (normalized === 'Alt+F4') return 'Closes the whole browser window on Windows.';
    if (normalized === 'Alt+Space') return 'Opens the window menu on Windows.';
    if (/^Alt\+(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|Enter)$/.test(normalized)) {
      return 'Used by the browser for history, page or address navigation.';
    }
    if (hasShift && ['T', 'N', 'I', 'A', 'B'].includes(key)) {
      return 'Chrome or Edge already uses this combination for its own toolbar.';
    }
    if (!hasShift) return `Alt+${key} opens a browser menu. Keep Alt together with Shift.`;
    return '';
  }

  if (hasCtrl && !hasShift) {
    if (hasAlt) return 'Ctrl+Alt is AltGr on many keyboards and types symbols. Add Shift or use Ctrl alone.';
    if (['W', 'T', 'N', 'L', 'R', 'P', 'S', 'O', 'D', 'F', 'H', 'J', 'U',
      'A', 'C', 'V', 'X', 'Z', 'Y'].includes(key)) {
      return `Ctrl+${key} belongs to the browser or to text editing.`;
    }
    if (/^[1-9]$/.test(key)) return 'Ctrl and a digit switches browser tabs.';
    if (key === 'Tab') return 'Ctrl+Tab switches browser tabs.';
    if (['F4', 'F5', 'Backspace', 'Delete'].includes(key)) return `Ctrl+${key} belongs to the browser.`;
    return '';
  }
  if (hasCtrl && hasShift) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
      return `Ctrl+Shift+${key} selects text in fields.`;
    }
    if (['N', 'T', 'W', 'Q', 'R', 'O', 'B', 'I', 'J', 'C', 'Tab', 'Delete'].includes(key)) {
      return `Ctrl+Shift+${key} belongs to the browser.`;
    }
  }
  return '';
}

/** Store one binding; `combo` may be `''` to unbind. */
export async function setKey(actionId, combo) {
  if (!ACTION_MAP.has(actionId)) return;
  const keys = getKeys();
  keys[actionId] = combo || '';
  await updateSettings({ keys });
}

/** Restore one action to its default. */
export async function resetKey(actionId) {
  const action = ACTION_MAP.get(actionId);
  if (!action) return;
  const keys = getKeys();
  keys[actionId] = action.default;
  await updateSettings({ keys });
}

/** Restore every action to its default. */
export async function resetKeys() {
  await updateSettings({ keys: defaultKeys() });
}

/**
 * Paint shortcut hints into tooltips and placeholder key caps.
 *
 *   [data-shortcut="app.explorer"]             → title="Files (Alt+Shift+F)"
 *   [data-shortcut-title="Close" data-shortcut="window.close"]
 *   [data-hint="system.launcher"]              → textContent = "Alt+Shift+Home"
 *
 * Safe to call again after settings change: the base title is remembered once
 * in `data-shortcut-title`.
 */
export function paintShortcutHints(root = document) {
  if (!root?.querySelectorAll) return;
  for (const node of root.querySelectorAll('[data-hint]')) {
    node.textContent = comboFor(node.dataset.hint);
  }
  for (const node of root.querySelectorAll('[data-shortcut]')) {
    if (!node.dataset.shortcutTitle) {
      node.dataset.shortcutTitle = (node.title || '').replace(/\s*\([^)]*\)$/, '');
    }
    const combo = comboFor(node.dataset.shortcut);
    node.title = combo ? `${node.dataset.shortcutTitle} (${combo})` : node.dataset.shortcutTitle;
  }
}
