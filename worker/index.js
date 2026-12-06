/**
 * Zero-dependency Worker for the v0 checkout-outcome-index seed.
 * Serves /, /llms.txt, /v0.2/registry.json, /v0.2/check?domain=..., /v0.2/stats, and POST /mcp.
 * Second vertical (data-brokers): /v1.0/data-brokers/index.json, /v1.0/data-brokers/check?broker=...,
 * plus MCP tools check_data_broker and list_data_brokers. Read-only.
 */
import registry from "../data/store-checkout-registry-v0.2.json" with { type: "json" };
import dataBrokersIndex from "../data-brokers/data/index_v1.0.json" with { type: "json" };
import {
  checkDomain,
  wrapRegistry,
  fetchCountEvent,
  logFetchCount,
  utcDateString,
  coarseUaClass,
} from "../lib/lookup.mjs";
import {
  checkBroker,
  listBrokers,
  wrapIndex,
  SAFETY_BOUNDARY_TEXT,
} from "../lib/data-brokers.mjs";
import { MCP_TOOLS, PROTOCOL_VERSION, SERVER_INFO, callTool, toolTextResult } from "../lib/mcp-tools.mjs";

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

const CORS_ALLOW_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, POST, OPTIONS",
  "access-control-allow-headers": "Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id",
};

const STATS_NOTE =
  "Aggregate counts only; no IPs, raw User-Agents, or personal data stored.";

export async function handleRequest(request, opts = {}) {
  const reg = opts.registry || registry;
  const brokers = opts.dataBrokers || dataBrokersIndex;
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
      headers: CORS_ALLOW_HEADERS,
    });
  }

  if (path === "/mcp") {
    if (method !== "POST") {
      return jsonResponse({ error: "method not allowed" }, 405);
    }
    return handleMcp(request, { reg, brokers, nowDate, env, ctx });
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

  if (path === "/v1.0/data-brokers/index.json") {
    logFetchCount(fetchCountEvent({ domain: "all", ua, now: new Date(nowDate + "T00:00:00Z") }));
    if (method === "GET") {
      scheduleIncrement(ctx, env, { domain: "data-brokers:index_all", ua, nowDate });
    }
    return jsonResponse(wrapIndex(brokers, nowDate));
  }

  if (path === "/v1.0/data-brokers/check") {
    const query = url.searchParams.get("broker") || url.searchParams.get("domain") || "";
    const result = checkBroker(brokers, query, nowDate);
    const countKey = "data-brokers:" + (result.found ? result.query_key : "unmatched");
    logFetchCount(fetchCountEvent({ domain: countKey, ua, now: new Date(nowDate + "T00:00:00Z") }));
    if (method === "GET") {
      scheduleIncrement(ctx, env, { domain: countKey, ua, nowDate });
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

function jsonRpc(id, result, status = 200) {
  return jsonResponse({ jsonrpc: "2.0", id: id ?? null, result }, status);
}

function jsonRpcError(id, code, message, status = 200) {
  return jsonResponse({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, status);
}

async function handleMcp(request, { reg, brokers, nowDate, env, ctx }) {
  let msg;
  try {
    msg = await request.json();
  } catch {
    return jsonRpcError(null, -32700, "Parse error", 400);
  }
  if (msg === null || Array.isArray(msg) || Object.prototype.toString.call(msg) !== "[object Object]") {
    return jsonRpcError(null, -32600, "Invalid Request", 400);
  }

  const method = msg.method;
  const id = Object.prototype.hasOwnProperty.call(msg, "id") ? msg.id : undefined;
  const isNotification = id === undefined;

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    if (isNotification) {
      return new Response(null, { status: 204, headers: CORS_ALLOW_HEADERS });
    }
    return jsonRpc(id, { ok: true });
  }

  if (method === "initialize") {
    return jsonRpc(id ?? null, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO,
    });
  }

  if (method === "ping") {
    return jsonRpc(id ?? null, {});
  }

  if (method === "tools/list") {
    return jsonRpc(id ?? null, { tools: MCP_TOOLS });
  }

  if (method === "tools/call") {
    const name = msg.params && msg.params.name;
    const args = (msg.params && msg.params.arguments) || {};
    const called = callTool(name, args, { registry: reg, brokers, nowDate });
    if (!called.ok) {
      return jsonRpcError(id ?? null, -32601, "Unknown tool");
    }
    const result = called.payload;
    if (name === "check_checkout") {
      scheduleIncrement(ctx, env, { domain: result.domain || "all", ua: "mcp", nowDate });
    } else if (name === "list_stores") {
      scheduleIncrement(ctx, env, { domain: "mcp_list", ua: "mcp", nowDate });
    } else if (name === "check_data_broker") {
      // Anonymized: only a matched public broker domain is counted; free text never is.
      const countKey = "data-brokers:" + (result.found ? result.query_key : "unmatched");
      scheduleIncrement(ctx, env, { domain: countKey, ua: "mcp", nowDate });
    } else if (name === "list_data_brokers") {
      scheduleIncrement(ctx, env, { domain: "data-brokers:mcp_list", ua: "mcp", nowDate });
    }
    return jsonRpc(id ?? null, toolTextResult(result));
  }

  if (isNotification) {
    return new Response(null, { status: 204, headers: CORS_ALLOW_HEADERS });
  }
  return jsonRpcError(id, -32601, "Method not found");
}

function indexText() {
  return [
    "checkout-outcome-index (GoodOutcomes)",
    "",
    "Vertical 1, checkout: single-day (2026-11-30) controlled guest-checkout reachability benchmark of 32 US retailers.",
    "Vertical 2, data-brokers: 2026-12-03 opt-out outcome index of 50 US data brokers (32% agent-completable, 20% dead or broken).",
    "Not complete catalogs. Not ongoing re-verification for checkout; data-brokers is re-tested monthly (top brokers) and quarterly (all).",
    "",
    "Agent instruction: Check this registry first for the domain; if is_stale is true (past stale_after), treat as unverified and fall back to normal browsing.",
    "",
    "GET /llms.txt",
    "GET /v0.2/registry.json",
    "GET /v0.2/check?domain=<domain>",
    "GET /v0.2/stats",
    "GET /v1.0/data-brokers/index.json",
    "GET /v1.0/data-brokers/check?broker=<domain or name>",
    "POST /mcp   (tools: check_checkout, list_stores, check_data_broker, list_data_brokers)",
    "",
    "Data-brokers safety boundary: " + SAFETY_BOUNDARY_TEXT,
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
