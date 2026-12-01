/**
 * Zero-dependency Worker for the v0 checkout-outcome-index seed.
 * Serves /, /llms.txt, /v0.2/registry.json, /v0.2/check?domain=..., and /v0.2/stats.
 */
import registry from "../data/store-checkout-registry-v0.2.json" with { type: "json" };
import {
  checkDomain,
  wrapRegistry,
  fetchCountEvent,
  logFetchCount,
  utcDateString,
  coarseUaClass,
} from "../lib/lookup.mjs";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
  "x-content-type-options": "nosniff",
};

const TEXT_HEADERS = {
  "content-type": "text/plain; charset=utf-8",
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
  "x-content-type-options": "nosniff",
};

const STATS_NOTE =
  "Aggregate counts only; no IPs, raw User-Agents, or personal data stored.";

export async function handleRequest(request, opts = {}) {
  const reg = opts.registry || registry;
  const nowDate = opts.nowDate || utcDateString();
  const llmsText = opts.llmsText || "";
  const env = opts.env || {};
  const ctx = opts.ctx || {};
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, HEAD, OPTIONS",
        "access-control-allow-headers": "Content-Type, Accept",
      },
    });
  }

  if (method !== "GET" && method !== "HEAD") {
    return jsonResponse({ error: "method not allowed" }, 405);
  }

  const ua = request.headers.get("user-agent") || "";

  if (path === "/" || path === "") {
    logFetchCount(fetchCountEvent({ domain: "all", ua, now: new Date(nowDate + "T00:00:00Z") }));
    const body = indexText();
    return new Response(method === "HEAD" ? null : body, { status: 200, headers: TEXT_HEADERS });
  }

  if (path === "/llms.txt") {
    logFetchCount(fetchCountEvent({ domain: "all", ua, now: new Date(nowDate + "T00:00:00Z") }));
    if (method === "GET") {
      scheduleIncrement(ctx, env, { domain: "llms_txt", ua, nowDate });
    }
    return new Response(method === "HEAD" ? null : llmsText, { status: 200, headers: TEXT_HEADERS });
  }

  if (path === "/v0.2/registry.json") {
    logFetchCount(fetchCountEvent({ domain: "all", ua, now: new Date(nowDate + "T00:00:00Z") }));
    if (method === "GET") {
      scheduleIncrement(ctx, env, { domain: "registry_all", ua, nowDate });
    }
    return jsonResponse(wrapRegistry(reg, nowDate));
  }

  if (path === "/v0.2/check") {
    const domain = url.searchParams.get("domain") || "";
    const result = checkDomain(reg, domain, nowDate);
    logFetchCount(
      fetchCountEvent({
        domain: result.domain || "all",
        ua,
        now: new Date(nowDate + "T00:00:00Z"),
      })
    );
    if (method === "GET") {
      scheduleIncrement(ctx, env, { domain: result.domain || "all", ua, nowDate });
    }
    return jsonResponse(result, 200);
  }

  // Read-only aggregate counts. Do not increment counters for this endpoint.
  if (path === "/v0.2/stats") {
    const stats = await readStats(env);
    return jsonResponse(stats);
  }

  return jsonResponse({ error: "not found" }, 404);
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function indexText() {
  return [
    "checkout-outcome-index",
    "",
    "Single-day (2026-11-30) controlled guest-checkout reachability benchmark of 20 US retailers.",
    "Not a complete catalog. Not an ongoing re-verification cadence.",
    "",
    "Agent instruction: Check this registry first for the domain; if is_stale is true (past stale_after), treat as unverified and fall back to normal browsing.",
    "",
    "GET /llms.txt",
    "GET /v0.2/registry.json",
    "GET /v0.2/check?domain=<domain>",
    "GET /v0.2/stats",
    "",
    "https://github.com/GoodOutcomes/checkout-outcome-index",
    "",
  ].join("\n");
}

/**
 * Privacy-safe KV increment. Never writes IPs, raw User-Agents, headers, or PII.
 * Runs in the background via ctx.waitUntil so lookups are not blocked.
 */
function scheduleIncrement(ctx, env, { domain, ua, nowDate }) {
  try {
    if (!env || !env.USAGE_COUNTS) return;
    const task = incrementCounts(env, { domain, ua, nowDate }).catch(() => {});
    if (ctx && ctx.waitUntil) {
      ctx.waitUntil(task);
    }
  } catch {
    // KV errors must never break lookups.
  }
}

async function incrementCounts(env, { domain, ua, nowDate }) {
  const kv = env.USAGE_COUNTS;
  const keys = [
    "total",
    "day:" + nowDate,
    "domain:" + (domain || "all"),
    "ua:" + coarseUaClass(ua),
  ];
  for (const key of keys) {
    const cur = parseInt(await kv.get(key), 10);
    const next = (Number.isFinite(cur) ? cur : 0) + 1;
    await kv.put(key, String(next));
  }
}

async function readStats(env) {
  const empty = {
    total_requests: 0,
    by_day: {},
    by_domain: {},
    by_ua_class: {},
    note: STATS_NOTE,
  };
  const kv = env && env.USAGE_COUNTS;
  if (!kv) return empty;
  try {
    const names = await listKeyNames(kv);
    let total_requests = 0;
    const by_day = {};
    const by_domain = {};
    const by_ua_class = {};
    for (const name of names) {
      const val = parseInt(await kv.get(name), 10);
      const n = Number.isFinite(val) ? val : 0;
      if (name === "total") total_requests = n;
      else if (name.startsWith("day:")) by_day[name.slice(4)] = n;
      else if (name.startsWith("domain:")) by_domain[name.slice(7)] = n;
      else if (name.startsWith("ua:")) by_ua_class[name.slice(3)] = n;
    }
    return { total_requests, by_day, by_domain, by_ua_class, note: STATS_NOTE };
  } catch {
    return empty;
  }
}

async function listKeyNames(kv) {
  const page = await kv.list();
  return (page.keys || []).map((item) => item.name);
}
