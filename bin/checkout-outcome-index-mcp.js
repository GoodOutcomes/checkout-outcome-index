#!/usr/bin/env node
/**
 * Local stdio MCP server for checkout-outcome-index.
 * Exposes the same four read-only tools as the hosted POST /mcp endpoint.
 * Reads seed data from this repository; no network calls.
 *
 *   npm run mcp
 *   node bin/checkout-outcome-index-mcp.js
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { utcDateString } from "../lib/lookup.mjs";
import { MCP_TOOLS, SERVER_INFO, callTool, toolTextResult } from "../lib/mcp-tools.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_REGISTRY = join(root, "data/store-checkout-registry-v0.2.json");
const DEFAULT_BROKERS = join(root, "data-brokers/data/index_v1.0.json");

function parseArgs(argv) {
  const out = { nowDate: null, registryPath: DEFAULT_REGISTRY, brokersPath: DEFAULT_BROKERS };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--date") out.nowDate = argv[++i];
    else if (a.startsWith("--date=")) out.nowDate = a.slice("--date=".length);
    else if (a === "--registry") out.registryPath = resolve(argv[++i]);
    else if (a.startsWith("--registry=")) out.registryPath = resolve(a.slice("--registry=".length));
    else if (a === "--brokers") out.brokersPath = resolve(argv[++i]);
    else if (a.startsWith("--brokers=")) out.brokersPath = resolve(a.slice("--brokers=".length));
    else if (a === "--help" || a === "-h") {
      console.error(
        [
          "Usage: checkout-outcome-index-mcp [--date YYYY-MM-DD] [--registry path] [--brokers path]",
          "Read-only stdio MCP server. Tools: check_checkout, list_stores, check_data_broker, list_data_brokers.",
        ].join("\n")
      );
      process.exit(0);
    } else if (a.startsWith("-")) {
      console.error("unknown flag: " + a);
      process.exit(2);
    }
  }
  return out;
}

function loadJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const registry = loadJson(opts.registryPath);
  const brokers = loadJson(opts.brokersPath);
  const nowDate = opts.nowDate || utcDateString();
  const ctx = { registry, brokers, nowDate };

  const server = new Server(SERVER_INFO, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: MCP_TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    const args = request.params.arguments || {};
    const called = callTool(name, args, ctx);
    if (!called.ok) {
      return {
        isError: true,
        content: [{ type: "text", text: called.message || "Unknown tool" }],
      };
    }
    return toolTextResult(called.payload);
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
