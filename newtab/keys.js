import { SHORTCUT_ACTIONS, IS_MAC, actionForEvent, comboFor, comboMatchesAction, getKeys } from '../shared/shortcuts.js';

/**
 * Shell-wide shortcut dispatch. Bindings live in shared/shortcuts.js and are
 * user-editable in Settings → Keyboard; nothing here hard-codes a chord.
 *
 * Every shell shortcut is `Alt+Shift` + a mnemonic key. The same handler runs
 * for keys pressed on the desktop and for keys pressed inside an app window
 * (WindowManager forwards those from the app document), so a shortcut behaves
 * the same wherever the focus is. Browser shortcuts (`browser.*`) belong to
 * the Browser app and are ignored here.
 */
export function createShellKeys({ wm, taskbar, commandBar, controlCenter, shortcutHelp }) {
  const withActive = (fn) => () => {
    const id = wm.activeId;
    if (!id) return;
    fn(id);
  };

  /** Close transient UI before running an action that does not own it. */
  const dismissTransient = () => {
    taskbar?.closeStartMenu?.();
    taskbar?.closePopover?.();
    controlCenter?.close?.();
    shortcutHelp?.close?.();
    if (commandBar?.isOpen?.()) commandBar.close?.();
  };

  const toggleTheme = () => { void taskbar.toggleTheme?.(); };

  const actions = {
    'window.cycle': () => { if (wm.windows.size) wm.cycle(); },
    'window.minimize': withActive((id) => wm.minimize(id)),
    'window.maximize': withActive((id) => {
      const win = wm.windows.get(id);
      if (win?.maximized) wm.restoreSize(id);
      else wm.maximize(id);
    }),
    'window.close': withActive((id) => wm.close(id)),

    'layout.left': withActive((id) => wm.tile(id, 'left')),
    'layout.right': withActive((id) => wm.tile(id, 'right')),
    'layout.centre': withActive((id) => wm.tile(id, 'center')),
    'layout.cycleTiles': withActive((id) => wm.cycleTile(id)),

    'system.launcher': () => {
      shortcutHelp?.close?.();
      controlCenter?.close?.();
      if (commandBar?.isOpen?.()) commandBar.close?.();
      taskbar.toggleStartMenu?.();
    },
    'system.command': () => {
      taskbar?.closeStartMenu?.();
      taskbar?.closePopover?.();
      controlCenter?.close?.();
      shortcutHelp?.close?.();
      if (commandBar.isOpen?.()) commandBar.close();
      else commandBar.open('');
    },
    'system.overview': () => shortcutHelp.toggle(),
    'system.control': () => {
      taskbar?.closeStartMenu?.();
      taskbar?.closePopover?.();
      if (commandBar?.isOpen?.()) commandBar.close?.();
      shortcutHelp?.close?.();
      controlCenter.toggle();
    },
    'system.theme': () => toggleTheme(),
    'system.desktop': () => wm.toggleShowDesktop(),
    'system.lock': () => taskbar.lockScreen(),
  };

  // Every app action opens the app, or brings its existing window back to the
  // front (restoring it when minimised). Extra windows stay available from the
  // dock menu, the desktop icon menu and the start menu.
  for (const action of SHORTCUT_ACTIONS) {
    if (!action.id.startsWith('app.')) continue;
    const appId = action.id.slice(4);
    actions[action.id] = () => {
      const existing = wm.list().filter((win) => win.appId === appId);
      if (!existing.length) {
        wm.open(appId);
        return;
      }
      const target = existing.find((win) => win.active && !win.minimized)
        || existing.find((win) => !win.minimized)
        || existing[0];
      if (target.minimized) wm.restore(target.id);
      wm.focus(target.id);
    };
  }

  // Actions that own the overlays they open; everything else dismisses them.
  const keepsOverlays = new Set(['system.launcher', 'system.command', 'system.overview', 'system.control']);

  function handle(event) {
    if (event.defaultPrevented || event.isComposing || event.repeat) return false;
    // The lock screen swallows every shortcut until the session is unlocked.
    const lock = document.querySelector('#lock-screen');
    if (lock && !lock.hidden) return false;
    // On macOS Alt is Option, and Option+Shift+letter types a symbol in text
    // fields — so there the shortcuts wait until focus leaves the field.
    if (IS_MAC && isTypingTarget(event.target)) return false;

    const id = actionForEvent(event);
    if (!id) return false;
    if (id.startsWith('browser.')) return false; // the Browser app owns those

    if (id === 'layout.quadrant') {
      const match = /^Digit([1-4])$/.exec(event.code || '');
      const digit = match ? Number(match[1]) : 1;
      const layouts = { 1: 'top-left', 2: 'top-right', 3: 'bottom-left', 4: 'bottom-right' };
      event.preventDefault();
      event.stopPropagation();
      dismissTransient();
      if (wm.activeId) wm.tile(wm.activeId, layouts[digit]);
      return true;
    }

    const run = actions[id];
    if (!run) return false;
    event.preventDefault();
    event.stopPropagation();
    if (!keepsOverlays.has(id)) dismissTransient();
    run();
    return true;
  }

  return {
    handle,
    actions,
    hint: (id) => comboFor(id),
    /** Shortcut currently bound to an action, for tooltips. */
    keys: getKeys,
    matchesAction(id, event) {
      return comboMatchesAction(id, event);
    },
  };
}

/**
 * True when the event came from a field where a letter would be typed. Used on
 * macOS, where Option+Shift+letter produces a symbol instead of a shortcut.
 *
 * Uses duck typing on purpose: events forwarded from an app iframe carry
 * elements from that frame's realm, which fail `instanceof Element` here.
 */
export function isTypingTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toUpperCase();
  if (tag === 'INPUT') {
    const type = String(target.type || 'text').toLowerCase();
    return !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(type);
  }
  if (tag === 'TEXTAREA') return true;
  if (target.isContentEditable === true) return true;
  return typeof target.closest === 'function' && !!target.closest('[contenteditable="true"]');
}
