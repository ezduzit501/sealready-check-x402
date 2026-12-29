// SealReady Check API (Vercel function, Express).
// Privacy: request inputs are never logged or stored.
import express from "express";
import { checkEligibility, describeInputs, RULES_VERSION, SUPPORTED_STATES } from "../lib/eligibility.js";
import { checkPaywall, localFacilitator } from "../lib/x402.js";
import { runAgent } from "../lib/agent.js";
import { runSetup } from "../lib/setup.js";
import {
  NETWORK, PAY_TO, AGENT_SECRET, RPC_URL, HORIZON_URL, ASSET_CONTRACT, PRICE_ASSET_CODE, PRICE_USD, PRICE_ATOMIC,
  FACILITATOR_URL, EXPLORER_TX, EXPLORER_ACCOUNT, EXPLORER_CONTRACT,
} from "../lib/config.js";

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Expose-Headers", "PAYMENT-REQUIRED, PAYMENT-RESPONSE");
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
});

const FIELDS = ["state", "level", "outcome", "years", "completed", "pending", "category", "felony_class"];
const pick = (q) => Object.fromEntries(FIELDS.filter((k) => q[k] !== undefined && q[k] !== "").map((k) => [k, String(q[k])]));
const baseUrl = (req) => `${req.headers["x-forwarded-proto"] || "https"}://${req.headers["x-forwarded-host"] || req.headers.host}`;

function facilitatorAddress() {
  try { return FACILITATOR_URL ? FACILITATOR_URL : localFacilitator().address; } catch { return null; }
}

app.get("/api/info", (req, res) => {
  const b = baseUrl(req);
  res.json({
    name: "SealReady Check",
    description: "Pay-per-request record sealing eligibility screening for AI agents, settled with x402 on Stellar. Informational only, not legal advice.",
    price: { display: PRICE_ASSET_CODE === "USDC" ? `${PRICE_USD} USDC` : `0.02 ${PRICE_ASSET_CODE}`, atomic: PRICE_ATOMIC, decimals: 7, assetCode: PRICE_ASSET_CODE, assetContract: ASSET_CONTRACT, assetExplorer: EXPLORER_CONTRACT(ASSET_CONTRACT) },
    x402: { version: 2, scheme: "exact", network: NETWORK, payTo: PAY_TO, payToExplorer: EXPLORER_ACCOUNT(PAY_TO), facilitator: facilitatorAddress(), feesSponsored: true },
    rulesVersion: RULES_VERSION,
    supportedStates: SUPPORTED_STATES,
    inputs: describeInputs(),
    endpoints: {
      paid: `${b}/api/check?state=AR&level=misdemeanor&outcome=convicted&years=2&completed=yes&pending=no`,
      demo: `${b}/api/demo?state=AZ&level=felony&felony_class=class%206&outcome=convicted&years=6&completed=yes&pending=no`,
      recent: `${b}/api/recent`,
      receipt: `${b}/api/receipt?tx=<transaction hash>`,
    },
    disclaimer: "Informational screening only. Not legal advice. Not a government or court service.",
  });
});

// Paid resource. The x402 middleware returns 402 until a valid payment signature arrives,
// then verifies, runs this handler, settles on Stellar, and adds the PAYMENT-RESPONSE header.
app.get("/api/check", checkPaywall(), (req, res) => {
  const result = checkEligibility(pick(req.query));
  res.status(result.ok ? 200 : 400).json({ result, network: NETWORK });
});

// Best-effort per-instance rate limit so the free demo can't be used to drain the demo wallet.
const hits = new Map();
function limited(req, max = 6, windowMs = 60_000) {
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "anon";
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > max;
}

// Free demo: runs the server-side agent (its own testnet wallet) against /api/check over real HTTP.
app.get("/api/demo", async (req, res) => {
  if (!AGENT_SECRET) return res.status(500).json({ error: "demo agent not configured" });
  if (limited(req)) return res.status(429).json({ error: "Too many demo runs from your address. Try again in a minute." });
  const q = pick(req.query);
  const pre = checkEligibility(q);
  if (!pre.ok) return res.status(400).json({ error: pre.error, field: pre.field }); // don't make the agent pay for bad input
  try {
    const out = await runAgent({ baseUrl: baseUrl(req), query: q, secret: AGENT_SECRET, rpcUrl: RPC_URL });
    res.status(out.ok ? 200 : 502).json(out);
  } catch (e) {
    res.status(500).json({ error: String(e?.message || e).slice(0, 500) });
  }
});

// Recent settlements: Soroban transactions submitted by the facilitator account.
app.get("/api/recent", async (req, res) => {
  try {
    const fac = facilitatorAddress();
    const r = await fetch(`${HORIZON_URL}/accounts/${fac}/operations?order=desc&limit=30`);
    const j = await r.json();
    const items = (j?._embedded?.records || [])
      .filter((o) => o.type === "invoke_host_function")
      .slice(0, 10)
      .map((o) => ({ hash: o.transaction_hash, created_at: o.created_at, explorer: EXPLORER_TX(o.transaction_hash) }));
    res.setHeader("Cache-Control", "s-maxage=10");
    res.json(items);
  } catch (e) {
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.get("/api/setup", async (req, res) => {
  if (!process.env.SETUP_TOKEN || req.query.token !== process.env.SETUP_TOKEN) return res.status(403).json({ error: "forbidden" });
  try { res.json(await runSetup(process.env, req.query.mode === "custom" ? "custom" : "usdc")); }
  catch (e) { res.status(500).json({ error: String(e?.message || e), stack: String(e?.stack || "").slice(0, 800) }); }
});

// Receipt verification: proves on-chain that a transaction paid this API the check price.
// Reads the settled Soroban transfer from Horizon (asset_balance_changes) for the given hash.
app.get("/api/receipt", async (req, res) => {
  const tx = String(req.query.tx || "");
  if (!/^[0-9a-f]{64}$/i.test(tx)) return res.status(400).json({ error: "tx must be a 64-character hex transaction hash" });
  try {
    const r = await fetch(`${HORIZON_URL}/transactions/${tx}/operations?limit=10`);
    if (r.status === 404) return res.status(404).json({ valid: false, error: "transaction not found on Stellar testnet" });
    const j = await r.json();
    const ops = j?._embedded?.records || [];
    const changes = ops.flatMap((o) => (o.asset_balance_changes || []).map((c) => ({ ...c, created_at: o.created_at, successful: o.transaction_successful })));
    const pay = changes.find((c) => c.to === PAY_TO && c.type === "transfer");
    const atomic = pay ? Math.round(Number(pay.amount) * 1e7) : 0;
    const valid = Boolean(pay && pay.successful !== false && atomic >= Number(PRICE_ATOMIC));
    res.setHeader("Cache-Control", "s-maxage=300");
    res.json({
      valid,
      transaction: tx,
      explorer: EXPLORER_TX(tx),
      payer: pay?.from || null,
      payTo: PAY_TO,
      amount: pay?.amount || null,
      asset: pay ? `${pay.asset_code || ""}${pay.asset_issuer ? ":" + pay.asset_issuer : ""}` : null,
      settledAt: pay?.created_at || null,
      note: valid ? "This transaction paid for one SealReady Check." : "No qualifying payment to this API was found in this transaction.",
    });
  } catch (e) {
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true, network: NETWORK }));

export default app;
