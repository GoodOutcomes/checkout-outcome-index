/**
 * Shared lookup and freshness logic for the v0 seed.
 * Used by the Worker and the read-only CLI / MCP wrapper.
 * Zero external dependencies.
 */

export const FEEDBACK_URL_FALLBACK =
  "https://github.com/GoodOutcomes/checkout-outcome-index/issues/new?template=outcome-report.yml";

export function utcDateString(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function addUtcDays(isoDate, days) {
  const parts = String(isoDate).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error("invalid date: " + isoDate);
  }
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days)));
  return dt.toISOString().slice(0, 10);
}

export function normalizeDomain(input) {
  let s = String(input ?? "").trim().toLowerCase();
  s = s.replace(/^https?:\/\//, "");
  const at = s.lastIndexOf("@");
  if (at !== -1) s = s.slice(at + 1);
  s = s.split("/")[0];
  s = s.split("?")[0];
  s = s.split("#")[0];
  s = s.replace(/\.+$/, "");
  if (s.includes(":") && !s.startsWith("[")) s = s.split(":")[0];
  s = s.replace(/^www\./, "");
  return s;
}

export function computeFreshness(lastVerifiedDate, nowIsoDate) {
  const last = String(lastVerifiedDate).slice(0, 10);
  const now = String(nowIsoDate).slice(0, 10);
  const reverify_after = addUtcDays(last, 7);
  const stale_after = addUtcDays(last, 14);
  let freshness_status;
  if (now > stale_after) freshness_status = "stale";
  else if (now >= reverify_after) freshness_status = "reverify_due";
  else freshness_status = "fresh";
  return {
    last_verified_date: last,
    reverify_after,
    stale_after,
    is_stale: freshness_status === "stale",
    freshness_status,
  };
}

export function seedLastVerifiedDate(registry) {
  const dates = (registry.stores || [])
    .map((s) => s.last_verified_date)
    .filter(Boolean)
    .sort();
  return dates[0] || "2026-11-30";
}

export function feedbackUrl(registry) {
  return registry?.feedback_url || FEEDBACK_URL_FALLBACK;
}

export function findStore(registry, domain) {
  const normalized = normalizeDomain(domain);
  if (!normalized) return { normalized, store: null };
  const store = (registry.stores || []).find((s) => s.domain === normalized) || null;
  return { normalized, store };
}

export function freshnessFields(registry, store, nowIsoDate) {
  const last = store?.last_verified_date || seedLastVerifiedDate(registry);
  return {
    ...computeFreshness(last, nowIsoDate),
    feedback_url: feedbackUrl(registry),
  };
}

export function checkDomain(registry, domain, nowIsoDate) {
  const now = nowIsoDate || utcDateString();
  const { normalized, store } = findStore(registry, domain);
  const freshness = freshnessFields(registry, store, now);
  if (!store) {
    return {
      found: false,
      domain: normalized,
      message: "not in seed",
      ...freshness,
    };
  }
  return {
    found: true,
    domain: normalized,
    store,
    ...freshness,
  };
}

export function wrapRegistry(registry, nowIsoDate) {
  const now = nowIsoDate || utcDateString();
  const freshness = freshnessFields(registry, null, now);
  return {
    ...registry,
    ...freshness,
    feedback_url: feedbackUrl(registry),
  };
}

export function classifyUa(ua) {
  const s = String(ua || "").toLowerCase();
  if (!s) return "unknown";
  if (/(bot|crawler|spider|curl|wget|httpie|python-requests|go-http|libwww|axios|node-fetch|\bmcp\b)/.test(s)) {
    return "script_or_agent";
  }
  if (/(mozilla|chrome|safari|firefox|edg\/)/.test(s)) return "browser";
  return "other";
}

/**
 * Coarse UA class for KV counters. Never persist the raw User-Agent string.
 * Only: curl, python, node, bot_agent, browser, other.
 */
export function coarseUaClass(ua) {
  const s = String(ua || "").toLowerCase();
  if (!s) return "other";
  if (/\bcurl\b|wget|httpie/.test(s)) return "curl";
  if (/python|aiohttp|urllib/.test(s)) return "python";
  if (/node-fetch|\bnode\b|undici|axios/.test(s)) return "node";
  if (/\bmcp\b/.test(s)) return "mcp";
  if (/(bot|crawler|spider|crawling)/.test(s)) return "bot_agent";
  if (/(mozilla|chrome|safari|firefox|edg\/)/.test(s)) return "browser";
  return "other";
}

/**
 * Privacy-safe usage event. Callers must not add IP, raw User-Agent, or other personal data.
 * Only a UTC date bucket, a normalized domain or "all", and a coarse UA class.
 */
export function fetchCountEvent({ domain, ua, now }) {
  return {
    date: utcDateString(now),
    domain: domain || "all",
    ua_class: classifyUa(ua),
  };
}

export function logFetchCount(event) {
  console.log(JSON.stringify({ fetch_count: event }));
}
