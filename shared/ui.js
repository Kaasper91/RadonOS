import { icon, radonMark } from './icons.js';

const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPE[char]);
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(value < 10240 ? 1 : 0)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(value < 10485760 ? 1 : 0)} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}

export function formatDate(timestamp, { withTime = false } = {}) {
  if (!timestamp) return '-';
  const date = new Date(timestamp);
  const text = date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return withTime ? `${text}, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : text;
}

export function relativeTime(timestamp) {
  const diff = Date.now() - Number(timestamp || 0);
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} h ago`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)} d ago`;
  return formatDate(timestamp);
}

export function debounce(fn, wait = 250) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Simple icon+label toast inside the current document.
 * `action: { label, run }` adds one button (for example Undo);
 * `type: 'error'` marks the toast as an error.
 */
export function toast(message, { type = 'info', title = '', iconName = null, timeout = 3200, action = null } = {}) {
  let stack = document.querySelector('.ros-toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'ros-toast-stack';
    document.body.appendChild(stack);
  }
  const node = document.createElement('div');
  node.className = `ros-toast ${type}`;
  if (type === 'error') node.setAttribute('role', 'alert');
  const glyph = iconName || (type === 'error' ? 'alert' : type === 'success' ? 'check-circle' : 'info');
  node.innerHTML = `
    ${icon(glyph, { size: 17 })}
    <div class="ros-toast-body">
      ${title ? `<div class="ros-toast-title">${escapeHtml(title)}</div>` : ''}
      <div class="ros-toast-text">${escapeHtml(message)}</div>
    </div>
    ${action ? `<button class="ros-toast-action" type="button">${escapeHtml(action.label)}</button>` : ''}`;
  stack.appendChild(node);
  let timer = null;
  let done = false;
  const remove = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 150);
  };
  node.querySelector('.ros-toast-action')?.addEventListener('click', (event) => {
    event.stopPropagation();
    remove();
    action.run?.();
  });
  node.addEventListener('click', remove);
  timer = setTimeout(remove, action ? Math.max(timeout, 6000) : timeout);
  return remove;
}

/** Keep Tab focus inside `container` while it is open. Returns true when handled. */
export function trapTabKey(container, event) {
  if (event.key !== 'Tab' || !container) return false;
  const nodes = [...container.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
    .filter((node) => !node.disabled && node.tabIndex !== -1 && node.offsetParent !== null);
  if (!nodes.length) return false;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === container || !container.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && (document.activeElement === last || document.activeElement === container)) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

/**
 * Promise-based modal.
 * actions: [{ label, value, variant, iconName }] - clicking resolves with value.
 */
export function showModal({
  title = '',
  subtitle = '',
  body = '',
  actions = [{ label: 'Close', value: null, variant: 'primary' }],
  iconName = null,
  width = 480,
  dismissible = true,
} = {}) {
  return new Promise((resolve) => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = document.createElement('div');
    backdrop.className = 'ros-modal-backdrop';

    const modal = document.createElement('div');
    modal.className = 'ros-modal';
    modal.style.width = `min(${width}px, 100%)`;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const head = document.createElement('div');
    head.className = 'ros-modal-head';
    head.innerHTML = `
      ${iconName ? `<span class="ros-modal-icon">${icon(iconName, { size: 19 })}</span>` : ''}
      <div style="min-width:0">
        <div class="ros-modal-title">${escapeHtml(title)}</div>
        ${subtitle ? `<div class="ros-modal-sub">${escapeHtml(subtitle)}</div>` : ''}
      </div>`;
    modal.appendChild(head);

    const content = document.createElement('div');
    content.className = 'ros-modal-body';
    if (body instanceof Node) content.appendChild(body);
    else content.innerHTML = body;
    modal.appendChild(content);

    const foot = document.createElement('div');
    foot.className = 'ros-modal-foot';
    for (const action of actions) {
      const button = document.createElement('button');
      button.className = `ros-btn ${action.variant || 'ghost'}`;
      button.type = 'button';
      if (action.iconName) button.innerHTML = icon(action.iconName, { size: 15 });
      button.appendChild(document.createTextNode(action.label));
      button.addEventListener('click', () => close(action.value));
      foot.appendChild(button);
    }
    modal.appendChild(foot);
    backdrop.appendChild(modal);

    let closed = false;
    function restoreFocus() {
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    }
    function close(value = null) {
      if (closed) return;
      closed = true;
      backdrop.classList.add('closing');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => { backdrop.remove(); restoreFocus(); }, 150);
      resolve(value);
    }

    function onKey(event) {
      if (event.key === 'Escape' && dismissible) {
        // A search field inside the modal clears itself on the first Escape.
        const target = event.target;
        if (target?.matches?.('input[data-escape-clear]') && target.value) return;
        event.stopPropagation();
        close(null);
        return;
      }
      trapTabKey(modal, event);
    }
    // Let modal bodies close the dialog through a bubbling event.
    modal.addEventListener('ros-modal-close', (event) => close(event.detail ?? null));

    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop && dismissible) close(null);
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    setTimeout(() => {
      const focusable = modal.querySelector('input, textarea, select, button.primary, button');
      focusable?.focus?.();
      if (focusable?.select) focusable.select();
    }, 30);
  });
}

export function promptDialog({
  title = 'Rename',
  label = 'Name',
  value = '',
  placeholder = '',
  confirmText = 'Save',
  validate = null,
  iconName = 'edit',
} = {}) {
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="ros-field" style="margin-top:4px">
      <label for="ros-prompt-input">${escapeHtml(label)}</label>
      <input id="ros-prompt-input" class="ros-input" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" spellcheck="false" aria-describedby="ros-prompt-error">
      <div class="ros-hint ros-prompt-error" id="ros-prompt-error" role="alert" hidden></div>
    </div>`;
  const input = form.querySelector('input');
  const error = form.querySelector('.ros-prompt-error');

  return new Promise((resolve) => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = document.createElement('div');
    backdrop.className = 'ros-modal-backdrop';
    backdrop.innerHTML = `
      <div class="ros-modal" style="width:min(420px,100%)" role="dialog" aria-modal="true" aria-labelledby="ros-prompt-title">
        <div class="ros-modal-head">
          <span class="ros-modal-icon">${icon(iconName, { size: 19 })}</span>
          <div><div class="ros-modal-title" id="ros-prompt-title">${escapeHtml(title)}</div></div>
        </div>
        <div class="ros-modal-body"></div>
        <div class="ros-modal-foot">
          <button class="ros-btn ghost" data-action="cancel" type="button">Cancel</button>
          <button class="ros-btn primary" data-action="ok" type="button">${escapeHtml(confirmText)}</button>
        </div>
      </div>`;
    backdrop.querySelector('.ros-modal-body').appendChild(form);

    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      backdrop.classList.add('closing');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => {
        backdrop.remove();
        if (previous && previous.isConnected) previous.focus({ preventScroll: true });
      }, 150);
      resolve(result);
    };
    const submit = () => {
      const next = input.value.trim();
      const problem = validate ? validate(next) : (!next ? 'Please enter a value' : null);
      if (problem) {
        error.textContent = problem;
        error.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      finish(next);
    };
    input.addEventListener('input', () => {
      if (!input.hasAttribute('aria-invalid')) return;
      input.removeAttribute('aria-invalid');
      error.hidden = true;
    });
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        finish(null);
        return;
      }
      trapTabKey(backdrop.querySelector('.ros-modal'), event);
    };

    backdrop.querySelector('[data-action="cancel"]').addEventListener('click', () => finish(null));
    backdrop.querySelector('[data-action="ok"]').addEventListener('click', submit);
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) finish(null);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submit();
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    setTimeout(() => { input.focus(); input.select(); }, 30);
  });
}

export async function confirmDialog({
  title = 'Are you sure?',
  message = '',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false,
  iconName = 'alert',
} = {}) {
  const result = await showModal({
    title,
    body: `<p>${escapeHtml(message)}</p>`,
    iconName,
    width: 420,
    actions: [
      { label: cancelText, value: false, variant: 'ghost' },
      { label: confirmText, value: true, variant: danger ? 'danger' : 'primary' },
    ],
  });
  return result === true;
}

/**
 * items: [{ label, iconName, shortcut, danger, disabled, action }, { separator: true }]
 */
export function showContextMenu(items, x, y) {
  document.querySelector('.ros-menu')?.remove();
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const menu = document.createElement('div');
  menu.className = 'ros-menu';
  menu.setAttribute('role', 'menu');

  for (const item of items) {
    if (item.separator) {
      const line = document.createElement('div');
      line.className = 'ros-menu-sep';
      menu.appendChild(line);
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `ros-menu-item${item.danger ? ' danger' : ''}`;
    button.setAttribute('role', 'menuitem');
    button.disabled = !!item.disabled;
    button.innerHTML = `
      ${item.iconName ? icon(item.iconName, { size: 16 }) : '<span style="width:16px"></span>'}
      <span>${escapeHtml(item.label)}</span>
      ${item.shortcut ? `<span class="shortcut">${escapeHtml(item.shortcut)}</span>` : ''}`;
    button.addEventListener('click', () => {
      close({ restore: false });
      item.action?.();
    });
    menu.appendChild(button);
  }

  menu.style.visibility = 'hidden';
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - rect.width - 8);
  const top = Math.min(y, window.innerHeight - rect.height - 8);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  menu.style.visibility = '';

  const enabled = () => [...menu.querySelectorAll('.ros-menu-item:not([disabled])')];
  const focusAt = (next) => {
    const list = enabled();
    if (!list.length) return;
    const at = ((next % list.length) + list.length) % list.length;
    list[at].focus();
  };
  focusAt(0);

  const close = ({ restore = true } = {}) => {
    const hadFocus = menu.contains(document.activeElement);
    menu.remove();
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('blur', onResize);
    if (restore && hadFocus && previous && previous.isConnected) previous.focus({ preventScroll: true });
  };
  const onOutside = (event) => {
    if (!menu.contains(event.target)) close({ restore: false });
  };
  const onResize = () => close({ restore: false });
  const onKey = (event) => {
    const list = enabled();
    const current = list.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAt(current + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt(current - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusAt(list.length - 1);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      focusAt(event.shiftKey ? current - 1 : current + 1);
    }
  };
  setTimeout(() => {
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onResize);
  }, 0);

  return close;
}

/**
 * Designed empty state: icon, short title, one sentence and optional actions.
 * `actionsHtml` is trusted markup, usually one or two .ros-btn elements.
 */
export function emptyState(iconName, title, text = '', actionsHtml = '') {
  return `
    <div class="ros-empty">
      <span class="ros-empty-icon">${icon(iconName, { size: 20 })}</span>
      <div class="ros-empty-title">${escapeHtml(title)}</div>
      ${text ? `<div class="ros-empty-text">${escapeHtml(text)}</div>` : ''}
      ${actionsHtml ? `<div class="ros-empty-actions">${actionsHtml}</div>` : ''}
    </div>`;
}

/** Fill every [data-icon] placeholder inside `root` (idempotent). */
export function paintIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((node) => {
    if (node.dataset.painted === '1') return;
    const name = node.dataset.icon;
    const size = Number(node.dataset.size) || 18;
    node.innerHTML = name === 'mark' ? radonMark(size) : icon(name, { size });
    node.dataset.painted = '1';
  });
}

/**
 * Launch another RadonOS app. Uses the desktop API when running inside a
 * RadonOS window and falls back to a plain tab during development.
 */
export function openApp(appId, args = {}) {
  const host = window.parent && window.parent !== window ? window.parent : null;
  const api = host?.RadonOS;
  if (api?.openApp) return api.openApp(appId, args);
  const url = new URL(`../${appId}/index.html`, document.baseURI);
  for (const [key, value] of Object.entries(args)) {
    if (value != null && value !== '') url.searchParams.set(key, String(value));
  }
  window.open(url.toString(), '_blank');
  return null;
}

/** Notify through the desktop taskbar when available, otherwise toast locally. */
export function notifyOwner(payload) {
  const host = window.parent && window.parent !== window ? window.parent : null;
  if (host?.RadonOS?.notify) {
    host.RadonOS.notify(payload);
    return;
  }
  toast(payload.body || '', { title: payload.title, type: payload.type, iconName: payload.iconName });
}

/** Window id of this app instance, when launched by the desktop. */
export function windowId() {
  return new URLSearchParams(location.search).get('wid');
}

/** Ask the desktop to close this window (terminal `exit`, etc). */
export function closeSelf() {
  const host = window.parent && window.parent !== window ? window.parent : null;
  const id = windowId();
  if (host?.RadonOS?.windows && id) {
    host.RadonOS.windows.close(id);
    return true;
  }
  return false;
}
