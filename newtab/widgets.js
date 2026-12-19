import { getSettings, updateSettings, onSettingsChange } from '../shared/settings.js';
import { icon } from '../shared/icons.js';
import { promptDialog, toast, escapeHtml, debounce, formatBytes } from '../shared/ui.js';
import { looksLikeAddress, normalizeAddress, mergeBookmarks, hostLabel } from '../shared/browserLinks.js';
import * as FS from '../shared/fs.js';

const WEATHER_KEY = 'radonos:weather-cache';
const WEATHER_TTL = 30 * 60 * 1000;

const CODES = [
  [[0], 'Clear sky', 'sun'],
  [[1, 2], 'Partly cloudy', 'cloud-sun'],
  [[3], 'Overcast', 'cloud'],
  [[45, 48], 'Foggy', 'cloud-fog'],
  [[51, 53, 55, 56, 57], 'Drizzle', 'cloud-rain'],
  [[61, 63, 65, 66, 67], 'Rain', 'cloud-rain'],
  [[71, 73, 75, 77], 'Snow', 'cloud-snow'],
  [[80, 81, 82], 'Showers', 'cloud-rain'],
  [[85, 86], 'Snow showers', 'cloud-snow'],
  [[95, 96, 99], 'Thunderstorm', 'cloud-lightning'],
];

function describeCode(code) {
  const match = CODES.find(([codes]) => codes.includes(Number(code)));
  return match ? { label: match[1], icon: match[2] } : { label: 'Unknown', icon: 'cloud' };
}

function demoWeather(city, unit) {
  const day = new Date().getDate();
  const baseC = 11 + Math.round(6 * Math.sin((day / 30) * Math.PI * 2));
  const toUnit = (c) => (unit === 'f' ? Math.round((c * 9) / 5 + 32) : c);
  const code = [0, 2, 3, 61][day % 4];
  const days = Array.from({ length: 4 }, (_, index) => {
    const offset = index - 1;
    const date = new Date(Date.now() + offset * 86400000);
    const temp = baseC + ((day + index * 3) % 7) - 3;
    return {
      label: index === 0 ? 'Now' : date.toLocaleDateString('en-GB', { weekday: 'short' }),
      code: [0, 2, 3, 61, 80][(day + index) % 5],
      min: toUnit(temp - 4),
      max: toUnit(temp + 3),
    };
  });
  return {
    city,
    unit,
    temp: toUnit(baseC),
    code,
    humidity: 58 + (day % 18),
    wind: 6 + (day % 9),
    days,
    demo: true,
  };
}

async function fetchWeather(city, unit) {
  const cache = readCache(city, unit);
  if (cache) return cache;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const geo = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
      { signal: controller.signal },
    ).then((res) => res.json());
    const place = geo?.results?.[0];
    if (!place) throw new Error('City not found');

    const params = new URLSearchParams({
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      current: 'temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min',
      forecast_days: '4',
      timezone: 'auto',
      temperature_unit: unit === 'f' ? 'fahrenheit' : 'celsius',
      wind_speed_unit: 'kmh',
    });
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`Weather HTTP ${res.status}`);
    const data = await res.json();
    const result = {
      city: place.name,
      region: place.country_code || '',
      unit,
      temp: Math.round(data.current.temperature_2m),
      code: data.current.weather_code,
      humidity: Math.round(data.current.relative_humidity_2m),
      wind: Math.round(data.current.wind_speed_10m),
      days: (data.daily?.time || []).slice(0, 4).map((iso, index) => ({
        label: index === 0 ? 'Now' : new Date(iso).toLocaleDateString('en-GB', { weekday: 'short' }),
        code: data.daily.weather_code[index],
        min: Math.round(data.daily.temperature_2m_min[index]),
        max: Math.round(data.daily.temperature_2m_max[index]),
      })),
      demo: false,
    };
    localStorage.setItem(WEATHER_KEY, JSON.stringify({ at: Date.now(), city, unit, data: result }));
    return result;
  } finally {
    clearTimeout(timer);
  }
}

function readCache(city, unit) {
  try {
    const cache = JSON.parse(localStorage.getItem(WEATHER_KEY) || 'null');
    if (cache && cache.city === city && cache.unit === unit && Date.now() - cache.at < WEATHER_TTL) {
      return cache.data;
    }
  } catch { /* ignore */ }
  return null;
}

/** A real favicon for the bookmark's own host, or one neutral monogram. */
function faviconFor(url) {
  try {
    const host = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(host)}`;
  } catch {
    return '';
  }
}

function monogram(title) {
  return (String(title || '?').trim().charAt(0) || '?').toUpperCase();
}

export function createWidgets({ wm }) {
  const host = document.getElementById('widgets');
  const docEl = document.documentElement;
  let monitorTimer = null;
  let sessionTimer = 0;
  let wmUnsubscribe = null;
  let weatherToken = 0;
  let relevantKey = '';

  const relevantSettings = () => {
    const settings = getSettings();
    return JSON.stringify([settings.widgets, settings.bookmarks, settings.weatherCity, settings.weatherUnit]);
  };

  function syncVisibility(settings) {
    const widgets = settings.widgets || {};
    const any = Object.values(widgets).some(Boolean);
    host.hidden = !any;
    docEl.style.setProperty('--widgets-w', any && window.innerWidth > 900 ? '344px' : '0px');
  }

  /* ------------------------------------------------------------- weather */
  function weatherWidget(settings) {
    if (!settings.widgets?.weather) return null;
    const widget = document.createElement('section');
    widget.className = 'widget weather-widget';
    widget.innerHTML = `
      <header class="widget-head"><span>Weather</span></header>
      <div class="weather-body">
        <div class="weather-main">
          <div class="weather-temp">--<sup>°</sup></div>
          <div class="weather-icon">${icon('cloud-sun', { size: 34 })}</div>
        </div>
        <button type="button" class="weather-place" data-action="weather-settings" title="Change city">
          <span>${escapeHtml(settings.weatherCity || 'Unknown')}</span>
          ${icon('chevron-down', { size: 13 })}
        </button>
        <div class="weather-desc">Fetching forecast…</div>
      </div>`;
    widget.querySelector('[data-action="weather-settings"]').addEventListener('click', () => {
      wm.open('settings', { args: { section: 'desktop' } });
    });
    hydrateWeather(widget, settings);
    return widget;
  }

  async function hydrateWeather(widget, settings) {
    const token = ++weatherToken;
    const city = settings.weatherCity || 'Amsterdam';
    const unit = settings.weatherUnit === 'f' ? 'f' : 'c';
    let data;
    try {
      data = await fetchWeather(city, unit);
    } catch (err) {
      console.warn('[RadonOS] Weather unavailable, using sample data', err);
      data = demoWeather(city, unit);
    }
    if (token !== weatherToken || !widget.isConnected) return;
    const body = widget.querySelector('.weather-body');
    if (!body) return;
    const current = describeCode(data.code);
    const symbol = data.unit === 'f' ? '°F' : '°C';
    const days = (data.days || []).slice(0, 4);

    body.innerHTML = `
      <div class="weather-main">
        <div class="weather-temp">${data.temp}<sup>${symbol}</sup></div>
        <div class="weather-icon">${icon(current.icon, { size: 34 })}</div>
      </div>
      <button type="button" class="weather-place" data-action="weather-settings" title="Change city">
        <span>${escapeHtml(data.city || city)}${data.region ? `, ${escapeHtml(data.region)}` : ''}</span>
        ${icon('chevron-down', { size: 13 })}
      </button>
      <div class="weather-desc">${current.label} · ${data.humidity}% · ${data.wind} km/h</div>
      <div class="weather-forecast">
        ${days.map((day) => `
          <div class="weather-day">
            <span class="wd-day">${escapeHtml(day.label)}</span>
            <span class="wic">${icon(describeCode(day.code).icon, { size: 16 })}</span>
            <b>${day.max}°</b>
            <span>${day.min}°</span>
          </div>`).join('')}
      </div>
      ${data.demo ? '<div class="weather-demo">Sample forecast · live service unavailable</div>' : ''}`;

    body.querySelector('[data-action="weather-settings"]').addEventListener('click', () => {
      wm.open('settings', { args: { section: 'desktop' } });
    });
  }

  /* --------------------------------------------------------------- notes */
  function notesWidget(settings) {
    if (!settings.widgets?.notes) return null;
    const widget = document.createElement('section');
    widget.className = 'widget note-widget';
    let stateTimer = 0;
    const saved = debounce(async (value, state) => {
      await updateSettings({ stickyNote: value });
      state.textContent = 'Saved';
      clearTimeout(stateTimer);
      stateTimer = setTimeout(() => { state.textContent = ''; }, 1800);
    }, 550);
    widget.innerHTML = `
      <header class="widget-head"><span>Note</span><span class="widget-state" data-role="state" aria-live="polite"></span></header>
      <textarea class="note-area" maxlength="4000" placeholder="Jot something down…">${escapeHtml(settings.stickyNote || '')}</textarea>
      <div class="note-meta"><span data-role="count">0 / 4000</span></div>`;
    const area = widget.querySelector('textarea');
    const count = widget.querySelector('[data-role="count"]');
    const state = widget.querySelector('[data-role="state"]');
    const refreshCount = () => { count.textContent = `${area.value.length} / 4000`; };
    refreshCount();
    area.addEventListener('input', () => {
      refreshCount();
      state.textContent = 'Saving…';
      saved(area.value, state);
    });
    return widget;
  }

  /* ----------------------------------------------------------- bookmarks */
  function bookmarksWidget(settings) {
    if (!settings.widgets?.bookmarks) return null;
    const bookmarks = Array.isArray(settings.bookmarks) ? settings.bookmarks : [];
    const widget = document.createElement('section');
    widget.className = 'widget bookmarks-widget';
    widget.innerHTML = `
      <header class="widget-head">
        <span>Bookmarks</span>
        <button type="button" class="widget-icon-btn" data-action="add" title="Add bookmark" aria-label="Add bookmark">
          ${icon('plus', { size: 14 })}
        </button>
      </header>
      ${bookmarks.length ? `<div class="bm-list">
        ${bookmarks.slice(0, 6).map((bookmark) => {
          const favicon = faviconFor(bookmark.url);
          return `
          <div class="bm-item">
            <button type="button" class="bm-open" data-url="${escapeHtml(bookmark.url)}" title="${escapeHtml(bookmark.url)}">
              <span class="bm-ico">
                <span class="bm-mono" aria-hidden="true">${escapeHtml(monogram(bookmark.title))}</span>
                <img class="bm-favicon" src="${escapeHtml(favicon)}" alt="" width="20" height="20" loading="lazy" referrerpolicy="no-referrer">
              </span>
              <span class="bm-text">
                <span class="bm-title">${escapeHtml(bookmark.title)}</span>
                <span class="bm-url">${escapeHtml(bookmark.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</span>
              </span>
            </button>
            <button type="button" class="bm-remove" data-remove="${escapeHtml(bookmark.id)}" title="Remove bookmark" aria-label="Remove ${escapeHtml(bookmark.title)}">
              ${icon('close', { size: 12 })}
            </button>
          </div>`;
        }).join('')}
      </div>
      <button type="button" class="bm-all" data-action="library">
        <span>All bookmarks (${bookmarks.length})</span>
        ${icon('arrow-right', { size: 13 })}
      </button>` : `
      <div class="bm-empty">
        <span>No bookmarks yet</span>
        <button type="button" class="bm-empty-add" data-action="add">Add the first one</button>
      </div>`}`;

    // The monogram is painted first; the real favicon fades in only if its
    // host answers. One neutral fallback, never a coloured letter badge.
    widget.querySelectorAll('.bm-favicon').forEach((img) => {
      const show = () => img.parentElement?.classList.add('has-icon');
      if (img.complete && img.naturalWidth > 0) show();
      else {
        img.addEventListener('load', show, { once: true });
        img.addEventListener('error', () => img.parentElement?.classList.remove('has-icon'), { once: true });
      }
    });

    widget.querySelectorAll('.bm-open').forEach((button) => {
      button.addEventListener('click', () => wm.open('browser', { args: { url: button.dataset.url } }));
    });
    widget.querySelectorAll('[data-remove]').forEach((button) => {
      button.addEventListener('click', async () => {
        const id = button.dataset.remove;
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
      });
    });
    widget.querySelectorAll('[data-action="add"]').forEach((button) => {
      button.addEventListener('click', addBookmark);
    });
    widget.querySelectorAll('[data-action="library"]').forEach((button) => {
      button.addEventListener('click', () => wm.open('browser', { args: { library: 'bookmarks' } }));
    });
    return widget;
  }

  async function addBookmark() {
    const title = await promptDialog({
      title: 'New bookmark',
      label: 'Name',
      placeholder: 'Favourite site',
      confirmText: 'Next',
      iconName: 'star',
    });
    if (!title) return;
    const url = await promptDialog({
      title: 'Bookmark URL',
      label: 'Address',
      value: 'https://',
      placeholder: 'example.com',
      confirmText: 'Save bookmark',
      iconName: 'link',
      validate: (value) => (looksLikeAddress(value) ? null : 'Enter an address like example.com'),
    });
    if (!url) return;
    const normalized = normalizeAddress(url);
    if (!normalized) return;
    const result = mergeBookmarks(getSettings().bookmarks || [], [{ title, url: normalized }]);
    if (!result.added) {
      toast('That site is already bookmarked', { iconName: 'info' });
      return;
    }
    await updateSettings({ bookmarks: result.bookmarks });
    toast('Bookmark added', { type: 'success', title: title || hostLabel(normalized) });
  }

  /* ------------------------------------------------------------- session */
  function sessionFooter() {
    if (!getSettings().widgets?.monitor) return null;
    const footer = document.createElement('footer');
    footer.className = 'widget-session';
    footer.innerHTML = `
      <span data-role="windows">–</span>
      <span class="widget-session-sep" aria-hidden="true"></span>
      <span data-role="storage">–</span>`;
    updateSession(footer);
    return footer;
  }

  /** Two measured facts. No heap figure, thread count or invented "live" state. */
  async function updateSession(footer) {
    if (!footer.isConnected) return;
    const windows = wm.list();
    const open = windows.filter((win) => !win.minimized).length;
    const winEl = footer.querySelector('[data-role="windows"]');
    if (winEl) {
      winEl.textContent = open === 0 ? 'No windows open' : `${open} window${open === 1 ? '' : 's'} open`;
    }
    try {
      const stats = await FS.stats();
      const storageEl = footer.querySelector('[data-role="storage"]');
      if (storageEl) {
        storageEl.textContent = `${formatBytes(stats.bytes)} in local files`;
        storageEl.title = `${stats.files} files · ${stats.folders} folders`;
      }
    } catch { /* storage stats are optional */ }
  }

  /* -------------------------------------------------------------- render */
  function render() {
    const settings = getSettings();
    clearInterval(monitorTimer);
    clearTimeout(sessionTimer);
    wmUnsubscribe?.();
    wmUnsubscribe = null;
    monitorTimer = null;
    syncVisibility(settings);
    host.innerHTML = '';
    if (host.hidden) return;

    const nodes = [
      weatherWidget(settings),
      notesWidget(settings),
      bookmarksWidget(settings),
      sessionFooter(),
    ].filter(Boolean);

    nodes.forEach((node) => host.appendChild(node));
    relevantKey = relevantSettings();

    const sessionNode = nodes.find((node) => node.classList.contains('widget-session'));
    if (sessionNode) {
      updateSession(sessionNode);
      // Follow window opens, closes and focus changes without waiting for the
      // slow interval, so the measured footer never reports a stale count.
      wmUnsubscribe = wm.subscribe(() => {
        clearTimeout(sessionTimer);
        sessionTimer = setTimeout(() => updateSession(sessionNode), 120);
      });
      monitorTimer = setInterval(() => updateSession(sessionNode), 5000);
    }

    if (!nodes.length) {
      host.hidden = true;
      docEl.style.setProperty('--widgets-w', '0px');
    }
  }

  window.addEventListener('resize', () => syncVisibility(getSettings()));
  const unsubscribe = onSettingsChange((settings) => {
    syncVisibility(settings);
    if (relevantSettings() !== relevantKey) render();
  });

  render();

  return {
    render,
    refresh: render,
    destroy() {
      clearInterval(monitorTimer);
      clearTimeout(sessionTimer);
      wmUnsubscribe?.();
      unsubscribe.then((off) => off?.());
    },
  };
}
