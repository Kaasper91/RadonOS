import { SHORTCUT_ACTIONS, SHORTCUT_GROUPS, LOCAL_KEYS, comboHtml, getKeys } from '../shared/shortcuts.js';
import { escapeHtml, trapTabKey } from '../shared/ui.js';

/**
 * The keyboard shortcut card (Alt+Shift+? by default).
 *
 * A read-only overview rendered straight from shared/shortcuts.js, so it
 * always matches the live bindings, the Settings editor and the Help app.
 * Rebind an action in Settings → Keyboard and this card follows.
 */
export function createShortcutHelp({ taskbar, commandBar, controlCenter } = {}) {
  const backdrop = document.querySelector('#shortcut-overview');
  const body = document.querySelector('#shortcut-body');
  const foot = document.querySelector('#shortcut-foot');
  const closeButton = document.querySelector('#shortcut-close');
  if (!backdrop || !body) {
    return { open() {}, close() {}, toggle() {}, refresh() {}, isOpen: () => false };
  }

  let listening = false;
  let previousFocus = null;
  const card = backdrop.querySelector('.shortcut-card');
  const isOpen = () => !backdrop.hidden;

  function render() {
    const keys = getKeys();
    const columns = SHORTCUT_GROUPS.map((group) => {
      const rows = SHORTCUT_ACTIONS.filter((action) => action.group === group.id && keys[action.id]);
      if (!rows.length) return '';
      return `
        <section class="shortcut-group" aria-label="${escapeHtml(group.label)}">
          <h3 class="shortcut-group-title">${escapeHtml(group.label)}</h3>
          <p class="shortcut-group-note">${escapeHtml(group.note)}</p>
          <div class="shortcut-rows">
            ${rows.map((action) => `
              <div class="shortcut-row">
                <span class="shortcut-row-label">${escapeHtml(action.label)}</span>
                <span class="shortcut-keys">${comboHtml(action.id)}</span>
              </div>`).join('')}
          </div>
        </section>`;
    }).join('');
    const local = `
      <section class="shortcut-group shortcut-group-local" aria-label="Inside apps (fixed)">
        <h3 class="shortcut-group-title">Inside apps (fixed)</h3>
        <p class="shortcut-group-note">Plain typing in a field or the Terminal never triggers these.</p>
        <div class="shortcut-rows">
          ${LOCAL_KEYS.map((item) => `
            <div class="shortcut-row shortcut-row-local">
              <span class="shortcut-row-label">${escapeHtml(item.label)}</span>
              <span class="shortcut-keys-text">${escapeHtml(item.keys)}</span>
            </div>`).join('')}
        </div>
      </section>`;
    body.innerHTML = `<div class="shortcut-columns">${columns || '<p class="shortcut-empty">Every rebindable shortcut is unbound. Restore them in Settings → Keyboard.</p>'}</div>${local}`;
    if (foot) {
      foot.innerHTML = `
        <span class="shortcut-foot-item">${comboHtml('system.overview')} open this card</span>
        <span class="shortcut-foot-item">${comboHtml('system.command')} open search</span>
        <span class="shortcut-foot-item"><kbd>&gt;</kbd> on the desktop opens search too</span>
        <span class="ros-spacer"></span>
        <span class="shortcut-foot-item">Rebind in Settings → Keyboard</span>`;
    }
  }

  function onKey(event) {
    if (!isOpen()) return;
    if (event.key === 'Tab') {
      trapTabKey(card, event);
      return;
    }
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  function onPointer(event) {
    if (event.target === backdrop) close();
  }

  function bind() {
    if (listening) return;
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('pointerdown', onPointer);
    listening = true;
  }

  function unbind() {
    if (!listening) return;
    document.removeEventListener('keydown', onKey);
    backdrop.removeEventListener('pointerdown', onPointer);
    listening = false;
  }

  function open() {
    if (isOpen()) {
      render();
      return;
    }
    taskbar?.closeStartMenu?.();
    taskbar?.closePopover?.();
    controlCenter?.close?.();
    if (commandBar?.isOpen?.()) commandBar.close?.();
    render();
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    backdrop.hidden = false;
    bind();
    // Move focus out of an app iframe so Esc and the other shortcuts reach
    // this document even when the card was opened while typing in an app.
    closeButton?.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen()) return;
    backdrop.hidden = true;
    unbind();
    if (previousFocus && previousFocus.isConnected && previousFocus !== document.body) {
      previousFocus.focus({ preventScroll: true });
    }
    previousFocus = null;
  }

  function toggle() {
    if (isOpen()) close();
    else open();
  }

  function refresh() {
    if (isOpen()) render();
  }

  closeButton?.addEventListener('click', close);
  return { open, close, toggle, refresh, isOpen };
}
