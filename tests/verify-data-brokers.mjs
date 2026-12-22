#!/usr/bin/env node
/**
 * Verification for the data-brokers vertical (index v1.0): schema, enums, summary, CSV parity,
 * lookup logic, freshness, Worker REST + MCP routing, CLI and stdio MCP. Zero dependencies.
 */
import { readFileSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkBroker, listBrokers, computeBrokerFreshness, findBroker, SAFETY_BOUNDARY_TEXT } from "../lib/data-brokers.mjs";
import { loadIndex } from "../mcp/check-broker.mjs";
import { handleRequest } from "../worker/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const index = loadIndex();
const llmsText = readFileSync(join(root, "llms.txt"), "utf8");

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
  assert(JSON.stringify(a) === JSON.stringify(b), msg + " (got " + JSON.stringify(a) + ", expected " + JSON.stringify(b) + ")");
}

const E = index.enums;
const R = index.records;
const FIELDS = [
  "broker", "domain", "opt_out_url", "parent_network", "umbrella_suppression", "umbrella_brands",
  "umbrella_parent", "broker_category", "cppa_registered", "search_required", "captcha_type",
  "captcha_difficulty", "cleared_first_attempt", "verification_method", "stated_removal_sla",
  "scope_of_removal", "dark_pattern_tags", "egress_delta", "outcome_code", "recommended_agent_action",
  "email_confirmation_observed", "email_latency_note", "friction_notes", "last_verified_at",
];

// ---- schema -------------------------------------------------------------
eq(index.schema_version, "1.0", "schema_version 1.0");
eq(index.vertical, "data-brokers", "vertical data-brokers");
eq(R.length, 50, "50 records");
eq(new Set(R.map((r) => r.domain)).size, 50, "domains unique");
eq(new Set(R.map((r) => r.broker)).size, 50, "broker names unique");
assert(R.every((r) => JSON.stringify(Object.keys(r)) === JSON.stringify(FIELDS)), "every record has exactly the v1.0 fields in order");
const RECHECKED_20261206 = new Set(["PeekYou", "BeenVerified", "USPhoneBook", "Radaris"]);
const RECHECKED_20261214 = new Set(["PublicRecordsNow", "OfficialUSA", "IDTrue", "Oracle Data Cloud (BlueKai)", "FamilyTreeNow", "CyberBackgroundChecks", "ThatsThem", "ZabaSearch", "PeopleLooker", "NeighborWho", "VoterRecords", "Cocofinder", "PeopleByName", "ZoomInfo"]);
const CHECKED_20261222 = new Set(["Spokeo", "TruePeopleSearch", "FastPeopleSearch", "Whitepages", "Intelius (PeopleConnect)", "MyLife", "PeopleFinders", "Nuwber", "ClustrMaps", "SearchPeopleFree", "SmartBackgroundChecks", "AdvancedBackgroundChecks", "411.com", "CheckPeople", "PrivateEye", "FastBackgroundCheck", "AnyWho", "SearchQuarry", "USA-People-Search", "PublicDataCheck", "Acxiom", "LexisNexis", "Epsilon", "Apollo.io", "RocketReach", "Lusha", "SignalHire", "Hunter.io", "LiveRamp", "Data Axle (Infogroup)", "Experian Marketing Services", "CoreLogic (Cotality)", "CyberBackgroundChecks"]);
assert(R.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.last_verified_at)), "last_verified_at is YYYY-MM-DD");
assert(CHECKED_20261222.size === 33, "33 brokers checked on 2026-12-22");
assert(R.filter((r) => CHECKED_20261222.has(r.broker)).every((r) => r.last_verified_at === "2026-12-22"), "2026-12-22 residential pass brokers last_verified_at 2026-12-22");
assert(R.filter((r) => !CHECKED_20261222.has(r.broker) && RECHECKED_20261214.has(r.broker)).every((r) => r.last_verified_at === "2026-12-14"), "cloud-egress re-read brokers last_verified_at 2026-12-14");
assert(R.filter((r) => !CHECKED_20261222.has(r.broker) && !RECHECKED_20261214.has(r.broker) && RECHECKED_20261206.has(r.broker)).every((r) => r.last_verified_at === "2026-12-06"), "re-checked brokers last_verified_at 2026-12-06");
assert(R.filter((r) => !CHECKED_20261222.has(r.broker) && !RECHECKED_20261206.has(r.broker) && !RECHECKED_20261214.has(r.broker)).every((r) => r.last_verified_at === "2026-12-03"), "other brokers last_verified_at 2026-12-03");
assert(R.every((r) => E.outcome_code.includes(r.outcome_code)), "outcome_code in enum");
assert(R.every((r) => E.recommended_agent_action.includes(r.recommended_agent_action)), "recommended_agent_action in enum");
assert(R.every((r) => E.broker_category.includes(r.broker_category)), "broker_category in enum");
assert(!R.some((r) => ["awaiting_email_confirmation", "not_listed_or_ambiguous"].includes(r.outcome_code)), "legacy outcome codes absent");
assert(R.every((r) => r.umbrella_parent === null || typeof r.umbrella_parent === "string"), "umbrella_parent nullable string");
assert(R.every((r) => r.email_confirmation_observed === null || typeof r.email_confirmation_observed === "boolean"), "email_confirmation_observed true/false/null");
const submitted = (r) => r.outcome_code === "submitted" || r.outcome_code === "waiting_user_verification";
assert(R.every((r) => submitted(r) === (r.email_confirmation_observed !== null)), "email_confirmation_observed null iff nothing submitted");
eq(R.find((r) => r.broker === "Radaris").email_confirmation_observed, null, "Radaris email_confirmation_observed null after 2026-12-06 recode");
eq(R.find((r) => r.broker === "Radaris").outcome_code, "error", "Radaris outcome_code error after 2026-12-06 recode");
eq(R.find((r) => r.broker === "Radaris").recommended_agent_action, "hand_off_to_user", "Radaris recommended_agent_action hand_off_to_user");

// ---- rules for recommended_agent_action --------------------------------
assert(R.filter((r) => r.recommended_agent_action === "skip_dead").every((r) => r.outcome_code === "error"), "skip_dead only on error");
assert(R.filter((r) => r.recommended_agent_action === "use_umbrella_parent").every((r) => r.umbrella_parent), "use_umbrella_parent needs umbrella_parent");
assert(R.filter((r) => r.recommended_agent_action === "automate_form").every(submitted), "automate_form only on submitted/waiting");

// ---- umbrella map -------------------------------------------------------
const parentOf = (name) => R.find((r) => r.broker === name).umbrella_parent;
eq(parentOf("PeopleLooker"), "BeenVerified", "PeopleLooker -> BeenVerified");
eq(parentOf("NeighborWho"), "BeenVerified", "NeighborWho -> BeenVerified");
eq(parentOf("AnyWho"), "Spokeo", "AnyWho -> Spokeo");
eq(parentOf("ZabaSearch"), "PeopleConnect / Intelius", "ZabaSearch -> PeopleConnect / Intelius");
eq(parentOf("411.com"), "Whitepages", "411.com -> Whitepages");
for (const n of ["SmartBackgroundChecks", "AdvancedBackgroundChecks", "FastBackgroundCheck", "USA-People-Search"]) {
  eq(parentOf(n), "Shared People-Search Compliance Network", n + " -> compliance network label");
}
eq(R.filter((r) => r.umbrella_parent).length, 9, "9 umbrella_parent records");

// ---- summary recomputed -------------------------------------------------
function count(key) {
  const o = {};
  for (const r of R) o[r[key]] = (o[r[key]] || 0) + 1;
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
}
const S = index.summary;
eq(S.brokers_tested, 50, "summary brokers_tested");
eq(S.outcome_counts, count("outcome_code"), "summary outcome_counts match records");
eq(S.recommended_agent_action_counts, count("recommended_agent_action"), "summary action counts match records");
eq(S.broker_category_counts, count("broker_category"), "summary category counts match records");
eq(S.email_confirmations_observed, R.filter((r) => r.email_confirmation_observed === true).length, "summary email_confirmations_observed");
eq(S.agent_completable, { count: 16, pct: 32 }, "headline 32% agent-completable (after 2026-12-22 pass)");
eq(S.dead_or_broken, { count: 10, pct: 20 }, "headline 20% dead or broken (after 2026-12-22 pass)");
eq(Object.values(S.outcome_counts).reduce((a, b) => a + b, 0), 50, "outcome counts sum to 50");

// ---- CSV parity ---------------------------------------------------------
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  return rows;
}
const csv = parseCsv(readFileSync(join(root, "data-brokers/data/index_v1.0.csv"), "utf8"));
eq(csv[0], FIELDS, "CSV header matches JSON fields");
eq(csv.length, 51, "CSV has 50 data rows");
const ci = (f) => FIELDS.indexOf(f);
assert(csv.slice(1).every((row, i) => row[ci("broker")] === R[i].broker && row[ci("outcome_code")] === R[i].outcome_code && row[ci("recommended_agent_action")] === R[i].recommended_agent_action && row[ci("broker_category")] === R[i].broker_category), "CSV rows align with JSON");
assert(csv.slice(1).every((row, i) => row[ci("friction_notes")] === R[i].friction_notes), "CSV friction_notes round-trip");

// ---- freshness ----------------------------------------------------------
const f0 = computeBrokerFreshness("2026-12-03", "2026-12-03");
eq([f0.reverify_after, f0.stale_after, f0.freshness_status, f0.is_stale], ["2027-01-02", "2027-03-03", "fresh", false], "freshness on day 0");
eq(computeBrokerFreshness("2026-12-03", "2027-01-02").freshness_status, "reverify_due", "reverify_due at +30d");
eq(computeBrokerFreshness("2026-12-03", "2027-03-03").is_stale, false, "not stale on stale_after day");
eq(computeBrokerFreshness("2026-12-03", "2027-03-04").is_stale, true, "stale at +91d");

// ---- lookup -------------------------------------------------------------
const sp = checkBroker(index, "WWW.Spokeo.com", "2026-12-03");
eq([sp.found, sp.matched_by, sp.recommended_agent_action], [true, "domain", "automate_form"], "spokeo.com by domain");
assert(sp.safety_boundary === SAFETY_BOUNDARY_TEXT, "lookup carries safety boundary");
eq(checkBroker(index, "Spokeo", "2026-12-03").matched_by, "name", "match by name");
eq(checkBroker(index, "Intelius", "2026-12-03").record.broker, "Intelius (PeopleConnect)", "match by name without parenthetical");
const tf = checkBroker(index, "TruthFinder", "2026-12-03");
eq([tf.found, tf.matched_by, tf.record.domain], [true, "umbrella_brand", "peopleconnect.us"], "umbrella brand resolves to parent record");
const pl = checkBroker(index, "peoplelooker.com", "2026-12-03");
eq(pl.recommended_agent_action, "use_umbrella_parent", "peoplelooker use_umbrella_parent");
eq(pl.umbrella_parent_record.broker, "BeenVerified", "peoplelooker parent record BeenVerified");
const az = checkBroker(index, "anywho.com", "2026-12-03");
eq(az.umbrella_parent_record.domain, "spokeo.com", "anywho parent record spokeo.com");
const zs = checkBroker(index, "zabasearch.com", "2026-12-03");
eq(zs.umbrella_parent_record.domain, "peopleconnect.us", "zabasearch parent record peopleconnect.us");
eq(checkBroker(index, "411.com", "2026-12-03").umbrella_parent_record.broker, "Whitepages", "411.com parent record Whitepages");
const miss = checkBroker(index, "example.com", "2026-12-03");
eq([miss.found, miss.message], [false, "not in index"], "unknown broker not found");
assert("is_stale" in miss && "feedback_url" in miss && miss.safety_boundary, "miss has freshness, feedback and boundary");
eq(checkBroker(index, "", "2026-12-03").found, false, "empty query not found");
eq(checkBroker(index, "spokeo.com", "2027-03-23").is_stale, true, "stale lookup flagged");
assert(/stale/.test(checkBroker(index, "spokeo.com", "2027-03-23").agent_guidance), "stale guidance says hand off");
assert(R.every((r) => findBroker(index, r.domain).record === r), "every domain resolves to its own record");
assert(R.every((r) => findBroker(index, r.broker).record === r), "every broker name resolves to its own record");
const lst = listBrokers(index, { recommended_agent_action: "automate_form" }, "2026-12-03");
eq(lst.count, 14, "list automate_form 14");
eq(listBrokers(index, { broker_category: "b2b_contact" }, "2026-12-03").count, 6, "list b2b_contact 6");
eq(listBrokers(index, {}, "2026-12-03").count, 50, "list all 50");
eq(listBrokers(index, { recommended_agent_action: "skip_dead", broker_category: "commercial_marketing" }, "2026-12-03").count, 1, "AND filters");

// ---- worker REST + MCP --------------------------------------------------
function createMockKv() {
  const store = new Map();
  return { store, async get(k) { return store.has(k) ? store.get(k) : null; }, async put(k, v) { store.set(k, v); }, async list() { return { keys: [...store.keys()].map((name) => ({ name })) }; } };
}
function createMockCtx() {
  const pending = [];
  return { waitUntil(p) { pending.push(p); }, async flush() { await Promise.all(pending.splice(0)); } };
}
const BASE = "https://checkout-outcome-index.goodoutcomes.workers.dev";
async function get(path, extra = {}) {
  const res = await handleRequest(new Request(BASE + path, { headers: { "user-agent": "test-client" } }), { nowDate: "2026-12-03", llmsText, ...extra });
  return { status: res.status, body: JSON.parse(await res.text()) };
}
async function mcp(body, extra = {}) {
  const res = await handleRequest(
    new Request(BASE + "/mcp", { method: "POST", headers: { "content-type": "application/json", "user-agent": "test-client" }, body: JSON.stringify(body) }),
    { nowDate: "2026-12-03", llmsText, ...extra }
  );
  return JSON.parse(await res.text());
}

const wIdx = await get("/v1.0/data-brokers/index.json");
eq(wIdx.status, 200, "worker index.json 200");
eq(wIdx.body.records.length, 50, "worker index.json 50 records");
eq(wIdx.body.freshness_status, "fresh", "worker index.json freshness fresh");
const wChk = await get("/v1.0/data-brokers/check?broker=spokeo.com");
eq([wChk.status, wChk.body.found, wChk.body.recommended_agent_action], [200, true, "automate_form"], "worker check spokeo");
eq((await get("/v1.0/data-brokers/check?broker=nope.example")).body.found, false, "worker check miss");
eq((await get("/v0.2/check?domain=quince.com", { nowDate: "2026-11-30" })).body.store.score, 4, "checkout vertical still routes");

const init = await mcp({ jsonrpc: "2.0", id: 1, method: "initialize" });
eq(init.result.serverInfo.version, "0.4.0", "mcp serverInfo.version 0.4.0");
const tools = (await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" })).result.tools;
eq(tools.map((t) => t.name).sort(), ["check_checkout", "check_data_broker", "list_data_brokers", "list_stores"], "mcp exposes both verticals");
for (const t of tools.filter((t) => t.name.endsWith("data_broker") || t.name.endsWith("data_brokers"))) {
  assert(/SAFETY BOUNDARY|safety boundary/i.test(t.description) && /street address/.test(t.description) && /never click email verification links/i.test(t.description), t.name + " description states the safety boundary");
}
const callB = await mcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "check_data_broker", arguments: { broker: "lexisnexis.com" } } });
const callBP = JSON.parse(callB.result.content[0].text);
eq([callBP.found, callBP.recommended_agent_action], [true, "hand_off_to_user"], "mcp check_data_broker lexisnexis hand_off_to_user");
const callL = await mcp({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_data_brokers", arguments: { recommended_agent_action: "skip_dead" } } });
eq(JSON.parse(callL.result.content[0].text).count, 9, "mcp list_data_brokers skip_dead 9");
const callC = await mcp({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "check_checkout", arguments: { domain: "walgreens.com" } } });
eq(JSON.parse(callC.result.content[0].text).store.score, 3, "mcp check_checkout unaffected (walgreens rescored 2026-12-22)");
eq((await mcp({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "nope", arguments: {} } })).error.code, -32601, "unknown tool still -32601");

// anonymized counters: matched public domain only; free text never stored
const kv = createMockKv();
const ctx = createMockCtx();
await mcp({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "check_data_broker", arguments: { broker: "Spokeo" } } }, { env: { USAGE_COUNTS: kv }, ctx });
await mcp({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "check_data_broker", arguments: { broker: "some free text typed by a person" } } }, { env: { USAGE_COUNTS: kv }, ctx });
await ctx.flush();
eq(kv.store.get("domain:data-brokers:spokeo.com"), "1", "counter keyed by matched broker domain");
eq(kv.store.get("domain:data-brokers:unmatched"), "1", "unmatched queries bucketed, text not stored");
assert(![...kv.store.keys()].some((k) => k.includes("free text")), "no free-text query key stored");

// llms parity + root text mentions
eq(llmsText, readFileSync(join(root, "worker/llms.txt"), "utf8"), "root llms.txt and worker/llms.txt identical");
assert(/data-brokers/.test(llmsText) && /check_data_broker/.test(llmsText) && /32%/.test(llmsText), "llms.txt documents the data-brokers vertical");
const readme = readFileSync(join(root, "README.md"), "utf8");
assert(/`checkout`/.test(readme) && /`data-brokers`/.test(readme), "root README lists both verticals");
const dbReadme = readFileSync(join(root, "data-brokers/README.md"), "utf8");
assert(/32%/.test(dbReadme) && /20%/.test(dbReadme) && /safety boundary/i.test(dbReadme) && /prompt_injection_observed/.test(dbReadme), "data-brokers README has headline, boundary, footnote");
for (const a of E.recommended_agent_action) assert(readFileSync(join(root, "data-brokers/AGENT_USAGE.md"), "utf8").includes('"recommended_agent_action": "' + a + '"'), "AGENT_USAGE has a JSON example for " + a);

// ---- CLI + stdio MCP ----------------------------------------------------
const cli = spawnSync(process.execPath, [join(root, "mcp/check-broker.mjs"), "spokeo.com", "--date", "2026-12-03"], { encoding: "utf8" });
eq(cli.status, 0, "CLI exit 0");
eq(JSON.parse(cli.stdout).recommended_agent_action, "automate_form", "CLI spokeo automate_form");
eq(JSON.parse(spawnSync(process.execPath, [join(root, "mcp/check-broker.mjs"), "Zaba", "Search", "--date", "2026-12-03"], { encoding: "utf8" }).stdout).found, true, "CLI multiword name");
eq(spawnSync(process.execPath, [join(root, "mcp/check-broker.mjs")], { encoding: "utf8" }).status, 2, "CLI without args exits 2");

await new Promise((resolve) => {
  const child = spawn(process.execPath, [join(root, "mcp/check-broker.mjs"), "--stdio", "--date", "2026-12-03"]);
  let out = "";
  child.stdout.on("data", (d) => (out += d.toString()));
  const send = (o) => { const b = JSON.stringify(o); child.stdin.write("Content-Length: " + Buffer.byteLength(b) + "\r\n\r\n" + b); };
  send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "check_data_broker", arguments: { broker: "peekyou.com" } } });
  setTimeout(() => {
    child.kill();
    assert(out.includes("check_data_broker") && out.includes("list_data_brokers"), "stdio MCP tools/list");
    assert(out.includes("skip_dead"), "stdio MCP check_data_broker returns skip_dead for peekyou");
    resolve();
  }, 800);
});

if (failed) {
  console.error("\n" + failed + " data-brokers check(s) failed");
  process.exit(1);
}
console.log("\nAll data-brokers checks passed.");
