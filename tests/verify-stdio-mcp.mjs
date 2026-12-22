#!/usr/bin/env node
/**
 * Verify the local stdio MCP server: initialize, tools/list, and tools/call
 * over stdio using the official SDK client. Also sends raw JSON-RPC lines.
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const serverPath = join(root, "bin/checkout-outcome-index-mcp.js");

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL:", msg);
  } else {
    console.log("ok:", msg);
  }
}

function eq(a, b, msg) {
  assert(a === b, msg + " (got " + JSON.stringify(a) + ", expected " + JSON.stringify(b) + ")");
}

async function testWithSdkClient() {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath, "--date", "2026-11-30"],
  });
  const client = new Client({ name: "checkout-outcome-index-verify", version: "0.0.0" });
  await client.connect(transport);

  const tools = await client.listTools();
  const names = (tools.tools || []).map((t) => t.name).sort();
  eq(names.join(","), "check_checkout,check_data_broker,list_data_brokers,list_stores", "sdk tools/list names");
  eq((tools.tools || []).length, 4, "sdk tools/list has 4 tools");

  const check = await client.callTool({ name: "check_checkout", arguments: { domain: "walgreens.com" } });
  const checkPayload = JSON.parse(check.content[0].text);
  eq(checkPayload.found, true, "sdk check_checkout walgreens found");
  eq(checkPayload.store.score, 3, "sdk check_checkout walgreens score 3 (rescored 2026-12-22)");
  eq(checkPayload.freshness_status, "fresh", "sdk check_checkout freshness fresh on 2026-11-30");
  assert("reverify_after" in checkPayload && "stale_after" in checkPayload, "sdk check_checkout has freshness fields");

  const missing = await client.callTool({ name: "check_checkout", arguments: { domain: "example.com" } });
  const missingPayload = JSON.parse(missing.content[0].text);
  eq(missingPayload.found, false, "sdk check_checkout example.com not in seed");

  const listed = await client.callTool({ name: "list_stores", arguments: { min_score: 4 } });
  const listedPayload = JSON.parse(listed.content[0].text);
  assert(listedPayload.count >= 1 && Array.isArray(listedPayload.stores), "sdk list_stores min_score 4 returns stores");
  assert(listedPayload.stores.every((s) => s.score >= 4), "sdk list_stores filters min_score");

  const broker = await client.callTool({ name: "check_data_broker", arguments: { broker: "spokeo.com" } });
  const brokerPayload = JSON.parse(broker.content[0].text);
  eq(brokerPayload.found, true, "sdk check_data_broker spokeo found");

  await client.close();
}

function sendLine(child, obj) {
  child.stdin.write(JSON.stringify(obj) + "\n");
}

async function testRawStdio() {
  const child = spawn(process.execPath, [serverPath, "--date", "2026-11-30"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "";
  const messages = [];
  let resolveMsg;
  const waiters = [];

  function nextMessage(timeoutMs = 5000) {
    if (messages.length) return Promise.resolve(messages.shift());
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("timed out waiting for stdio MCP message; got: " + buf)), timeoutMs);
      waiters.push((msg) => {
        clearTimeout(t);
        resolve(msg);
      });
    });
  }

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (waiters.length) waiters.shift()(msg);
      else messages.push(msg);
    }
  });

  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  try {
    sendLine(child, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "raw-verify", version: "0.0.0" },
      },
    });
    const init = await nextMessage();
    eq(init.id, 1, "raw initialize id");
    assert(init.result && init.result.serverInfo, "raw initialize has serverInfo");
    eq(init.result.serverInfo.name, "checkout-outcome-index", "raw initialize server name");
    eq(init.result.protocolVersion, "2024-11-05", "raw initialize protocolVersion");
    assert(init.result.capabilities && "tools" in init.result.capabilities, "raw initialize advertises tools");

    sendLine(child, { jsonrpc: "2.0", method: "notifications/initialized" });

    sendLine(child, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const listed = await nextMessage();
    const names = (listed.result.tools || []).map((t) => t.name);
    assert(names.includes("check_checkout"), "raw tools/list includes check_checkout");
    assert(names.includes("list_stores"), "raw tools/list includes list_stores");
    assert(names.includes("check_data_broker"), "raw tools/list includes check_data_broker");
    assert(names.includes("list_data_brokers"), "raw tools/list includes list_data_brokers");
    eq(names.length, 4, "raw tools/list has 4 tools");

    sendLine(child, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "check_checkout", arguments: { domain: "walgreens.com" } },
    });
    const called = await nextMessage();
    const payload = JSON.parse(called.result.content[0].text);
    eq(payload.found, true, "raw tools/call check_checkout walgreens found");
    eq(payload.store.score, 3, "raw tools/call walgreens score 3 (rescored 2026-12-22)");
  } finally {
    child.kill();
  }
  if (stderr && /error/i.test(stderr)) {
    console.error("server stderr:", stderr);
  }
}

try {
  await testWithSdkClient();
  await testRawStdio();
} catch (err) {
  failed += 1;
  console.error("FAIL:", err);
}

if (failed) {
  console.error(failed + " failure(s)");
  process.exit(1);
}
console.log("stdio MCP tests passed");
