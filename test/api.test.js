// API tests that need no network: the x402 challenge, metadata, input validation, MCP handshake.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { Keypair } from "@stellar/stellar-sdk";

const payTo = Keypair.random();
process.env.PAYTO_PUBLIC = payTo.publicKey();
process.env.FACILITATOR_SECRET = Keypair.random().secret();
process.env.AGENT_SECRET = Keypair.random().secret();
process.env.SETUP_TOKEN = "test-token";

let server, base;
before(async () => {
  const { default: app } = await import("../api/index.js");
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());

const q = "state=AR&level=misdemeanor&outcome=convicted&years=2&completed=yes&pending=no";

test("GET /api/check without payment returns 402 with Stellar exact requirements", async () => {
  const r = await fetch(`${base}/api/check?${q}`);
  assert.equal(r.status, 402);
  const hdr = r.headers.get("payment-required");
  assert.ok(hdr, "PAYMENT-REQUIRED header present");
  const req = JSON.parse(Buffer.from(hdr, "base64").toString());
  assert.equal(req.x402Version, 2);
  const a = req.accepts[0];
  assert.equal(a.scheme, "exact");
  assert.equal(a.network, "stellar:testnet");
  assert.equal(a.amount, "200000"); // 0.02 USDC, 7 decimals
  assert.equal(a.payTo, payTo.publicKey());
  assert.match(a.asset, /^C[A-Z2-7]{55}$/); // Soroban contract id (USDC SAC)
  assert.equal(a.extra.areFeesSponsored, true);
});

test("GET /api/check with a garbage payment signature is rejected and never served", async () => {
  const r = await fetch(`${base}/api/check?${q}`, { headers: { "PAYMENT-SIGNATURE": Buffer.from("{}").toString("base64") } });
  assert.notEqual(r.status, 200);
});

test("GET /api/info describes price, network and inputs", async () => {
  const j = await (await fetch(`${base}/api/info`)).json();
  assert.equal(j.x402.network, "stellar:testnet");
  assert.equal(j.x402.payTo, payTo.publicKey());
  assert.deepEqual(j.supportedStates, ["AR", "TX", "AZ"]);
  assert.ok(j.inputs.fields.state);
  assert.match(j.disclaimer, /Not legal advice/);
});

test("GET /api/demo rejects bad input before the agent pays anything", async () => {
  const r = await fetch(`${base}/api/demo?state=ZZ&level=felony&outcome=convicted&years=1`);
  assert.equal(r.status, 400);
  assert.equal((await r.json()).field, "state");
});

test("GET /api/receipt validates the hash format", async () => {
  const r = await fetch(`${base}/api/receipt?tx=nope`);
  assert.equal(r.status, 400);
});

test("GET /api/setup is guarded", async () => {
  const r = await fetch(`${base}/api/setup?token=wrong`);
  assert.equal(r.status, 403);
});

test("MCP server lists the paid tool", async () => {
  const p = spawn(process.execPath, ["agent/mcp.mjs"], { env: { ...process.env, AGENT_SECRET: "" } });
  const lines = [];
  p.stdout.on("data", (d) => lines.push(...d.toString().trim().split("\n")));
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) + "\n");
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
  await new Promise((r) => setTimeout(r, 1500));
  p.kill();
  const msgs = lines.map((l) => JSON.parse(l));
  assert.equal(msgs[0].result.serverInfo.name, "sealready-check");
  const names = msgs[1].result.tools.map((t) => t.name);
  assert.deepEqual(names, ["sealready_check", "sealready_budget"]);
  assert.deepEqual(msgs[1].result.tools[0].inputSchema.properties.state.enum, ["AR", "TX", "AZ"]);
});
