/**
 * Shared read-only MCP tool definitions and handlers.
 * Used by the Worker POST /mcp endpoint and the local stdio MCP server.
 * Looks up seed data only; no network calls and no write tools.
 */

import { checkDomain, freshnessFields } from "./lookup.mjs";
import { checkBroker, listBrokers, SAFETY_BOUNDARY_TEXT, ACTIONS } from "./data-brokers.mjs";

export const PROTOCOL_VERSION = "2024-11-05";
export const SERVER_INFO = { name: "checkout-outcome-index", version: "0.4.0" };

export const MCP_TOOLS = [
  {
    name: "check_checkout",
    description:
      "Look up a store domain in the 2026-11-30 32-store guest-checkout reachability seed. Read-only. Returns the store record plus freshness fields, or found=false / not in seed.",
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Store domain, such as walgreens.com" },
      },
      required: ["domain"],
    },
  },
  {
    name: "list_stores",
    description:
      "List tracked store domains with score and guest_checkout_supported. Optional min_score filters to stores with score >= min_score. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        min_score: {
          type: "number",
          description: "Optional minimum score (inclusive), such as 4",
        },
      },
    },
  },
  {
    name: "check_data_broker",
    description:
      "Look up a US data broker (domain, name, or umbrella brand) in the 2026-12-03 50-broker opt-out outcome index. Read-only. Returns the outcome record, recommended_agent_action (automate_form | hand_off_to_user | skip_dead | use_umbrella_parent), next_step and freshness fields, or found=false / not in index. " +
      "SAFETY BOUNDARY: " + SAFETY_BOUNDARY_TEXT,
    inputSchema: {
      type: "object",
      properties: {
        broker: { type: "string", description: "Broker domain or name, such as spokeo.com or Spokeo" },
      },
      required: ["broker"],
    },
  },
  {
    name: "list_data_brokers",
    description:
      "List tracked data brokers with broker_category, outcome_code and recommended_agent_action, plus the index summary. Optional AND-combined filters. Read-only. Same safety boundary as check_data_broker: " +
      SAFETY_BOUNDARY_TEXT,
    inputSchema: {
      type: "object",
      properties: {
        recommended_agent_action: { type: "string", enum: ACTIONS },
        broker_category: {
          type: "string",
          enum: ["people_search", "b2b_contact", "commercial_marketing", "credit_property"],
        },
        outcome_code: { type: "string", description: "Optional outcome_code filter, such as waiting_user_verification" },
      },
    },
  },
];

/**
 * Run one read-only tool against the in-memory seed data.
 * @returns {{ ok: true, payload: object } | { ok: false, message: string }}
 */
export function callTool(name, args, { registry, brokers, nowDate }) {
  const a = args || {};
  if (name === "check_checkout") {
    return { ok: true, payload: checkDomain(registry, a.domain || "", nowDate) };
  }
  if (name === "list_stores") {
    let stores = (registry.stores || []).map((s) => ({
      domain: s.domain,
      score: s.score,
      guest_checkout_supported: s.guest_checkout_supported,
    }));
    if (a.min_score !== undefined && a.min_score !== null && a.min_score !== "") {
      const min = Number(a.min_score);
      if (Number.isFinite(min)) {
        stores = stores.filter((s) => s.score >= min);
      }
    }
    return {
      ok: true,
      payload: {
        stores,
        count: stores.length,
        ...freshnessFields(registry, null, nowDate),
      },
    };
  }
  if (name === "check_data_broker") {
    return { ok: true, payload: checkBroker(brokers, a.broker || a.domain || "", nowDate) };
  }
  if (name === "list_data_brokers") {
    return {
      ok: true,
      payload: listBrokers(
        brokers,
        {
          recommended_agent_action: a.recommended_agent_action,
          broker_category: a.broker_category,
          outcome_code: a.outcome_code,
        },
        nowDate
      ),
    };
  }
  return { ok: false, message: "Unknown tool" };
}

export function toolTextResult(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload) }] };
}
