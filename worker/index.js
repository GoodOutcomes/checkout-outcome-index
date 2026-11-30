/**
 * Zero-dependency Worker for the v0 checkout-outcome-index seed.
 * Serves /, /llms.txt, /v0.2/registry.json, and /v0.2/check?domain=...
 */
import registry from "../data/store-checkout-registry-v0.2.json" with { type: "json" };
import {
  checkDomain,
  wrapRegistry,
  fetchCountEvent,
  logFetchCount,
  utcDateString,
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

export function handleRequest(request, opts = {}) {
  const reg = opts.registry || registry;
  const nowDate = opts.nowDate || utcDateString();
  const llmsText = opts.llmsText || "";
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
    return new Response(method === "HEAD" ? null : llmsText, { status: 200, headers: TEXT_HEADERS });
  }

  if (path === "/v0.2/registry.json") {
    logFetchCount(fetchCountEvent({ domain: "all", ua, now: new Date(nowDate + "T00:00:00Z") }));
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
    return jsonResponse(result, 200);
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
    "",
    "https://github.com/GoodOutcomes/checkout-outcome-index",
    "",
  ].join("\n");
}

export default {
  async fetch(request) {
    // llms.txt is loaded only when bundled or when the caller passes opts.llmsText.
    // In a published Worker, wrangler can be pointed at the repo-root llms.txt, or
    // the publish step can inject it. For this local draft, Node tests pass llmsText.
    let llmsText = "";
    try {
      llmsText = (await import("../llms.txt", { with: { type: "text" } })).default;
    } catch {
      llmsText = "See llms.txt in the repository root.";
    }
    return handleRequest(request, { llmsText });
  },
};
