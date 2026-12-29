#!/usr/bin/env node
// SealReady Check as an MCP tool (stdio). Gives any MCP-capable AI agent a paid tool that
// pays for itself over x402 on Stellar, with a hard per-session spending cap.
//
// Claude Desktop / any MCP client config:
// { "mcpServers": { "sealready-check": {
//     "command": "node", "args": ["/path/to/sealready-check-x402/agent/mcp.mjs"],
//     "env": { "AGENT_SECRET": "S...testnet...", "SEALREADY_URL": "https://sealready-check-x402.vercel.app", "MAX_SPEND_USDC": "0.50" } } } }
import { createInterface } from "node:readline";
import { runAgent } from "../lib/agent.js";
import { describeInputs } from "../lib/eligibility.js";

const BASE = process.env.SEALREADY_URL || "https://sealready-check-x402.vercel.app";
const SECRET = process.env.AGENT_SECRET || "";
const CAP_ATOMIC = Math.round(Number(process.env.MAX_SPEND_USDC || "0.50") * 1e7);
let spentAtomic = 0;

const inputs = describeInputs();
const props = {};
for (const [k, v] of Object.entries(inputs.fields || inputs)) {
  props[k] = { type: ["number", "integer"].includes(v?.type) ? "number" : "string", description: v?.description || k, ...(Array.isArray(v?.enum) ? { enum: v.enum } : {}) };
}
const TOOLS = [
  {
    name: "sealready_check",
    description:
      "Screen whether a criminal record may be sealable (Arkansas sealing, Texas expunction or nondisclosure, Arizona sealing). Costs 0.02 testnet USDC per call, paid automatically over x402 on Stellar testnet. Informational only, not legal advice. Returns verdict, waiting period, reasons, primary-source citations and the Stellar transaction hash of the payment.",
    inputSchema: { type: "object", properties: props, required: ["state", "level", "outcome", "years"] },
  },
  {
    name: "sealready_budget",
    description: "Show how much this session has spent on SealReady checks and the remaining cap. Free.",
    inputSchema: { type: "object", properties: {} },
  },
];

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const reply = (id, result) => send({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });
const text = (obj, isError = false) => ({ content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }], isError });

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") {
    return reply(id, {
      protocolVersion: params?.protocolVersion || "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "sealready-check", version: "1.0.0" },
    });
  }
  if (method === "notifications/initialized" || id === undefined) return;
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: TOOLS });
  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments || {};
    if (name === "sealready_budget") {
      return reply(id, text({ spentUSDC: spentAtomic / 1e7, capUSDC: CAP_ATOMIC / 1e7, remainingUSDC: (CAP_ATOMIC - spentAtomic) / 1e7 }));
    }
    if (name !== "sealready_check") return fail(id, -32602, `unknown tool ${name}`);
    if (!SECRET) return reply(id, text("AGENT_SECRET is not set. Give this MCP server a funded Stellar testnet key.", true));
    const remaining = CAP_ATOMIC - spentAtomic;
    if (remaining <= 0) return reply(id, text(`Spending cap reached (${CAP_ATOMIC / 1e7} USDC this session). Not paying.`, true));
    const query = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)]));
    try {
      const out = await runAgent({ baseUrl: BASE, query, secret: SECRET, maxAtomic: remaining });
      if (out.ok) {
        const paid = Number(out.steps.find((s) => s.label === "402 Payment Required")?.detail?.amount || 0);
        spentAtomic += paid;
      }
      return reply(id, text(out.ok ? { result: out.result, payment: out.settlement, spentThisSessionUSDC: spentAtomic / 1e7 } : out, !out.ok));
    } catch (e) {
      return reply(id, text(`Check failed: ${e?.message || e}`, true));
    }
  }
  if (id !== undefined) fail(id, -32601, `method not found: ${method}`);
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  handle(msg).catch((e) => msg?.id !== undefined && fail(msg.id, -32603, String(e?.message || e)));
});
