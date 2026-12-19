/**
 * Frame-blocking headers and the extension-side rule that stops them from
 * arriving inside RadonOS.
 *
 * A page that answers with `X-Frame-Options` or a CSP `frame-ancestors`
 * directive is refused by the browser before any RadonOS code can react, so the
 * only way to draw it inside the Browser window is for those headers not to be
 * there. The hosted build cannot do that: it is only files on a static host.
 * The extension can, because `declarativeNetRequest` rewrites responses inside
 * the browser.
 *
 * The rule is a session-scoped rule with two limits:
 *   - `resourceTypes: ['sub_frame']` — top-level browsing keeps its policy, so
 *     a page opened in a real tab is unaffected;
 *   - `tabIds` — only tabs that show the RadonOS new-tab page. Every site loaded
 *     in the Browser, listed or not, loads without frame headers; ordinary tabs
 *     in the same browser keep their clickjacking protection.
 *
 * Dropping `Content-Security-Policy` also drops that page's own script policy
 * inside the frame, which is the price of embedding a site that sets
 * `frame-ancestors`. The frame is sandboxed without `allow-top-navigation`, so
 * the page still cannot navigate the desktop away.
 */

/** Hosts known to send frame-blocking headers. Used for the hosted fallback notice. */
export const EMBED_BLOCKED = new Set([
  'google.com', 'www.google.com', 'youtube.com', 'www.youtube.com', 'github.com',
  'twitter.com', 'x.com', 'reddit.com', 'www.reddit.com', 'instagram.com',
  'facebook.com', 'www.facebook.com', 'netflix.com', 'linkedin.com', 'amazon.com',
  'stackoverflow.com', 'tiktok.com', 'discord.com', 'whatsapp.com', 'openai.com',
  'chat.openai.com', 'mail.google.com', 'drive.google.com', 'figma.com',
  'open.spotify.com', 'spotify.com', 'notion.so', 'medium.com', 'duckduckgo.com',
]);

/** Session rule id, kept stable so tabs are refreshed rather than added to. */
export const RULE_ID = 4241;

/** Headers that make a browser refuse to frame a page. */
export const FRAME_HEADERS = ['X-Frame-Options', 'Frame-Options', 'Content-Security-Policy'];

const cleanIds = (tabIds = []) => [...new Set(
  [...tabIds].map((id) => Number(id)).filter((id) => Number.isInteger(id) && id >= 0),
)];

/** True when `url` is a RadonOS new-tab page (where all apps, Browser included, live). */
export function isRadonPageUrl(url, { extensionId } = {}) {
  try {
    const parsed = new URL(String(url || ''));
    const id = extensionId || globalThis.chrome?.runtime?.id;
    if (parsed.protocol !== 'chrome-extension:') return false;
    if (id && parsed.hostname !== id) return false;
    return parsed.pathname.endsWith('/newtab/index.html');
  } catch {
    return false;
  }
}

/** The session rule that drops frame headers from subframes in RadonOS tabs. */
export function frameRule(tabIds = []) {
  return {
    id: RULE_ID,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      responseHeaders: FRAME_HEADERS.map((header) => ({ header, operation: 'remove' })),
    },
    condition: {
      resourceTypes: ['sub_frame'],
      tabIds: cleanIds(tabIds),
    },
  };
}

function isCurrentRule(rule, ids) {
  if (!rule || rule.id !== RULE_ID) return false;
  const condition = rule.condition || {};
  const wanted = frameRule(ids);
  const headerKey = (headers) => JSON.stringify((headers || []).map((header) => ({
    header: String(header.header || '').toLowerCase(),
    operation: header.operation,
  })).sort((a, b) => a.header.localeCompare(b.header)));
  return rule.action?.type === 'modifyHeaders'
    && headerKey(rule.action.responseHeaders) === headerKey(wanted.action.responseHeaders)
    && Array.isArray(condition.resourceTypes)
    && condition.resourceTypes.length === 1
    && condition.resourceTypes[0] === 'sub_frame'
    && !condition.requestDomains
    && JSON.stringify([...(condition.tabIds || [])].map(Number).sort((a, b) => a - b)) === JSON.stringify(ids);
}

/**
 * Sync the session rule to the open RadonOS tabs. Never throws: `{ ok: false }`
 * means this build or browser cannot unframe pages. An empty `tabIds` removes
 * the rule so no other tab keeps relaxed framing.
 */
export async function syncFrameRules({ dnr, tabIds = [] } = {}) {
  const api = dnr || globalThis.chrome?.declarativeNetRequest;
  if (!api?.updateSessionRules) return { ok: false, reason: 'unsupported' };
  const ids = cleanIds(tabIds);
  try {
    const existing = (await api.getSessionRules?.()) || [];
    const ours = existing.some((rule) => rule.id === RULE_ID);
    if (!ids.length) {
      if (ours) await api.updateSessionRules({ removeRuleIds: [RULE_ID], addRules: [] });
      return { ok: true, active: false, tabIds: [] };
    }
    const rule = frameRule(ids);
    if (isCurrentRule(existing.find((entry) => entry.id === RULE_ID), ids)) {
      return { ok: true, active: true, id: RULE_ID, tabIds: ids, kept: true };
    }
    await api.updateSessionRules({ removeRuleIds: [RULE_ID], addRules: [rule] });
    return { ok: true, active: true, id: RULE_ID, tabIds: ids };
  } catch (error) {
    return { ok: false, reason: String(error?.message || error) };
  }
}

/** Remove the old profile-wide dynamic rule left behind by earlier versions. */
export async function clearLegacyFrameRule({ dnr } = {}) {
  const api = dnr || globalThis.chrome?.declarativeNetRequest;
  if (!api?.updateDynamicRules || !api?.getDynamicRules) return { ok: false, reason: 'unsupported' };
  try {
    const existing = await api.getDynamicRules();
    if (!existing.some((rule) => rule.id === RULE_ID)) return { ok: true, removed: false };
    await api.updateDynamicRules({ removeRuleIds: [RULE_ID], addRules: [] });
    return { ok: true, removed: true };
  } catch (error) {
    return { ok: false, reason: String(error?.message || error) };
  }
}
