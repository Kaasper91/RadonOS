/**
 * The RadonOS Browser proxy.
 *
 * Every website the Browser opens is loaded through the Cloudflare Worker in
 * `worker/index.js`: the frame only ever loads `PROXY_ORIGIN/p/<address>`.
 * The worker fetches the page server side and removes the headers that stop a
 * site from being framed, so sites like GitHub, YouTube, Spotify, Wikipedia,
 * Photopea and Excalidraw draw inside the Browser window. The address bar,
 * history and bookmarks keep the real address; only the frame sees the proxy.
 *
 * A few pages are sign-in or payment walls that cannot run in any frame. They
 * get the Browser's notice with an "Open in new tab" button instead.
 */

export const PROXY_ORIGIN = 'https://radon-proxy.kaasper.workers.dev';

/** localStorage key that lets tests or a self-hosted worker change the proxy address. */
export const PROXY_OVERRIDE_KEY = 'radonos.browser.proxy';

/** Hosts that are sign-in or payment walls and never render inside a frame. */
export const EMBED_DENIED = new Set([
  'accounts.google.com',
  'accounts.youtube.com',
  'login.microsoftonline.com',
  'login.live.com',
  'appleid.apple.com',
  'paypal.com',
  'www.paypal.com',
  'checkout.stripe.com',
  'pay.google.com',
  'pay.spotify.com',
  'auth.openai.com',
  'login.yahoo.com',
  'signin.aws.amazon.com',
]);

/** The proxy origin in use: the deployed worker, or a local/staging one set for tests. */
export function proxyOrigin() {
  try {
    const override = localStorage.getItem(PROXY_OVERRIDE_KEY);
    if (override && /^https?:\/\/[^/\s]+/i.test(override)) return override.trim().replace(/\/+$/, '');
  } catch { /* storage may be blocked */ }
  return PROXY_ORIGIN;
}

/** The frame address for a real site address. */
export function proxyUrl(url, origin = proxyOrigin()) {
  return `${origin}/p/${String(url)}`;
}

/** True when an address is a proxied frame address. */
export function isProxyUrl(url, origin = proxyOrigin()) {
  return String(url || '').startsWith(`${origin}/p/`);
}

/** The real site address behind a proxied frame address, or '' when it is not one. */
export function proxyTarget(url, origin = proxyOrigin()) {
  const value = String(url || '');
  const prefix = `${origin}/p/`;
  if (value.startsWith(prefix)) return value.slice(prefix.length);
  return '';
}

/** True when `url` points at a sign-in or payment wall that cannot run in a frame. */
export function isEmbedDenied(url) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (!host) return false;
  if (EMBED_DENIED.has(host)) return true;
  return [...EMBED_DENIED].some((domain) => host.endsWith(`.${domain}`));
}
