#!/usr/bin/env node
// Run the SealReady Check agent from your terminal against any deployment.
// Usage: AGENT_SECRET=S... node agent/cli.mjs https://<host> state=TX level=misdemeanor outcome=deferred years=3 completed=yes pending=no
import { runAgent } from "../lib/agent.js";

const [, , baseUrl = "http://localhost:3000", ...pairs] = process.argv;
const query = Object.fromEntries(pairs.map((p) => p.split("=")));
if (!process.env.AGENT_SECRET) {
  console.error("Set AGENT_SECRET to a funded Stellar testnet secret key with a USDC trustline and balance.");
  process.exit(1);
}
const out = await runAgent({ baseUrl, query, secret: process.env.AGENT_SECRET });
for (const s of out.steps) console.log(`[${String(s.t).padStart(5)} ms] ${s.label}`, s.detail ? JSON.stringify(s.detail) : "");
if (out.ok) {
  console.log("\nVerdict:", out.result.verdict, "|", out.result.remedy);
  console.log("Settled on Stellar testnet:", out.settlement?.explorer);
} else {
  console.error("\nFailed:", out.error);
  process.exit(1);
}
