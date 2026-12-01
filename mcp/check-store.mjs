#!/usr/bin/env node
/**
 * Read-only v0 tool: check_store_checkout(domain).
 * CLI:  node mcp/check-store.mjs <domain> [--date YYYY-MM-DD] [--registry path]
 * MCP:  node mcp/check-store.mjs --stdio
 * Zero external npm dependencies. No write tools.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stdin, stdout } from "node:process";
import { checkDomain, utcDateString } from "../lib/lookup.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_REGISTRY = join(here, "../data/store-checkout-registry-v0.2.json");

export function loadRegistry(path = DEFAULT_REGISTRY) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/**
 * @param {string} domain
 * @param {{ nowDate?: string, registry?: object, registryPath?: string }} [opts]
 */
export function check_store_checkout(domain, opts = {}) {
  const registry = opts.registry || loadRegistry(opts.registryPath || DEFAULT_REGISTRY);
  const nowDate = opts.nowDate || utcDateString();
  return checkDomain(registry, domain, nowDate);
}

function parseArgs(argv) {
  const out = { domain: null, nowDate: null, registryPath: DEFAULT_REGISTRY, stdio: false, help: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--stdio") out.stdio = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--date") out.nowDate = argv[++i];
    else if (a === "--registry") out.registryPath = resolve(argv[++i]);
    else if (a.startsWith("--date=")) out.nowDate = a.slice("--date=".length);
    else if (a.startsWith("--registry=")) out.registryPath = resolve(a.slice("--registry=".length));
    else if (a.startsWith("-")) {
      throw new Error("unknown flag: " + a);
    } else rest.push(a);
  }
  out.domain = rest[0] || null;
  return out;
}

function helpText() {
  return [
    "Usage:",
    "  node mcp/check-store.mjs <domain> [--date YYYY-MM-DD] [--registry path]",
    "  node mcp/check-store.mjs --stdio [--date YYYY-MM-DD] [--registry path]",
    "",
    "Read-only tool: check_store_checkout(domain).",
    "Domains are lowercased and a leading www. is stripped.",
    "Every response includes last_verified_date, reverify_after, stale_after,",
    "is_stale, freshness_status, and feedback_url.",
  ].join("\n");
}

async function runStdio(opts) {
  const registry = loadRegistry(opts.registryPath);
  const defaultDate = opts.nowDate || utcDateString();

  const tools = [
    {
      name: "check_store_checkout",
      description:
        "Look up a store domain in the 2026-11-30 32-store guest-checkout reachability seed. Read-only. Returns the store record or found=false / not in seed, always with freshness fields.",
      inputSchema: {
        type: "object",
        properties: {
          domain: { type: "string", description: "Store domain, such as quince.com" },
        },
        required: ["domain"],
      },
    },
  ];

  async function handleMessage(msg) {
    const { id, method, params } = msg;
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "checkout-outcome-index", version: "0.2.1" },
        },
      };
    }
    if (method === "notifications/initialized" || method === "notifications/cancelled") {
      return null;
    }
    if (method === "ping") return { jsonrpc: "2.0", id, result: {} };
    if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools } };
    if (method === "tools/call") {
      const name = params?.name;
      const args = params?.arguments || {};
      if (name !== "check_store_checkout") {
        return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown tool" } };
      }
      const result = check_store_checkout(args.domain, { registry, nowDate: defaultDate });
      return {
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(result) }] },
      };
    }
    if (id === undefined || id === null) return null;
    return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
  }

  let buf = Buffer.alloc(0);
  stdin.on("data", async (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (true) {
      const splitAt = buf.indexOf("\r\n\r\n");
      if (splitAt === -1) break;
      const header = buf.slice(0, splitAt).toString("utf8");
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        buf = buf.slice(splitAt + 4);
        continue;
      }
      const len = Number(match[1]);
      const bodyStart = splitAt + 4;
      if (buf.length < bodyStart + len) break;
      const body = buf.slice(bodyStart, bodyStart + len).toString("utf8");
      buf = buf.slice(bodyStart + len);
      let msg;
      try {
        msg = JSON.parse(body);
      } catch {
        continue;
      }
      const reply = await handleMessage(msg);
      if (reply) writeMcp(reply);
    }
  });
}

function writeMcp(obj) {
  const body = Buffer.from(JSON.stringify(obj), "utf8");
  stdout.write("Content-Length: " + body.length + "\r\n\r\n");
  stdout.write(body);
}

function main() {
  const argv = process.argv.slice(2);
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(String(err.message || err));
    process.exit(2);
  }
  if (opts.help) {
    console.log(helpText());
    return;
  }
  if (opts.stdio) {
    runStdio(opts);
    return;
  }
  if (!opts.domain) {
    console.error(helpText());
    process.exit(2);
  }
  const result = check_store_checkout(opts.domain, {
    nowDate: opts.nowDate,
    registryPath: opts.registryPath,
  });
  stdout.write(JSON.stringify(result, null, 2) + "\n");
}

const isDirect = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isDirect) main();
