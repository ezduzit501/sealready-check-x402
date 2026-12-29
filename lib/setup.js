// One-time testnet setup, run inside the deployment (guarded by SETUP_TOKEN).
// - Funds the demo accounts with Friendbot (testnet XLM only).
// - Adds trustlines for the payment asset.
// - mode=usdc: swaps testnet XLM for Circle testnet USDC on the Stellar DEX (path payment).
// - mode=custom: issues a test stablecoin "SRUSD" and deploys its Stellar Asset Contract.
import {
  Keypair, Asset, Horizon, TransactionBuilder, Networks, Operation, rpc, BASE_FEE,
} from "@stellar/stellar-sdk";
import { HORIZON_URL, RPC_URL } from "./config.js";

const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const horizon = new Horizon.Server(HORIZON_URL);

async function exists(pub) {
  try { await horizon.loadAccount(pub); return true; } catch { return false; }
}
async function friendbot(pub) {
  if (await exists(pub)) return { pub, funded: "already" };
  const r = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(pub)}`);
  const j = await r.json().catch(() => ({}));
  return { pub, funded: r.ok, hash: j.hash || j.id };
}
async function submit(kp, ops) {
  const acct = await horizon.loadAccount(kp.publicKey());
  let b = new TransactionBuilder(acct, { fee: "10000", networkPassphrase: Networks.TESTNET }).setTimeout(60);
  for (const op of ops) b = b.addOperation(op);
  const tx = b.build();
  tx.sign(kp);
  const res = await horizon.submitTransaction(tx);
  return res.hash;
}
async function hasTrust(pub, asset) {
  const a = await horizon.loadAccount(pub);
  return a.balances.some((b) => b.asset_code === asset.code && b.asset_issuer === asset.issuer);
}
async function balances(pub) {
  try {
    const a = await horizon.loadAccount(pub);
    return a.balances.map((b) => ({ asset: b.asset_type === "native" ? "XLM" : `${b.asset_code}`, balance: b.balance }));
  } catch (e) { return { error: String(e.message || e) }; }
}

export async function runSetup(env, mode = "usdc") {
  const out = { mode, steps: [] };
  const kp = (s) => Keypair.fromSecret(s);
  const payto = kp(env.PAYTO_SECRET), fac = kp(env.FACILITATOR_SECRET), agent = kp(env.AGENT_SECRET);
  for (const k of [payto, fac, agent]) out.steps.push({ friendbot: await friendbot(k.publicKey()) });

  if (mode === "usdc") {
    for (const k of [payto, agent]) {
      if (!(await hasTrust(k.publicKey(), USDC))) out.steps.push({ trustline: k.publicKey(), hash: await submit(k, [Operation.changeTrust({ asset: USDC })]) });
    }
    try {
      const paths = await horizon.strictSendPaths(Asset.native(), "500", [USDC]).call();
      out.steps.push({ paths: paths.records.slice(0, 3).map((p) => ({ dest: p.destination_amount, path: p.path.length })) });
      if (paths.records.length) {
        const best = paths.records[0];
        const hash = await submit(agent, [Operation.pathPaymentStrictSend({
          sendAsset: Asset.native(), sendAmount: "500", destination: agent.publicKey(), destAsset: USDC,
          destMin: (Number(best.destination_amount) * 0.9).toFixed(7),
          path: best.path.map((p) => (p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code, p.asset_issuer))),
        })]);
        out.steps.push({ swap: hash });
      } else out.steps.push({ swap: "no DEX path from XLM to testnet USDC" });
    } catch (e) {
      out.steps.push({ swapError: String(e?.response?.data?.extras?.result_codes ? JSON.stringify(e.response.data.extras.result_codes) : e.message || e) });
    }
  } else {
    const issuer = kp(env.ISSUER_SECRET);
    out.steps.push({ friendbot: await friendbot(issuer.publicKey()) });
    const SRUSD = new Asset("SRUSD", issuer.publicKey());
    for (const k of [payto, agent]) {
      if (!(await hasTrust(k.publicKey(), SRUSD))) out.steps.push({ trustline: k.publicKey(), hash: await submit(k, [Operation.changeTrust({ asset: SRUSD })]) });
    }
    out.steps.push({ mint: await submit(issuer, [Operation.payment({ destination: agent.publicKey(), asset: SRUSD, amount: "100" })]) });
    const contractId = SRUSD.contractId(Networks.TESTNET);
    out.contractId = contractId;
    try {
      const server = new rpc.Server(RPC_URL);
      const acct = await server.getAccount(issuer.publicKey());
      let tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.createStellarAssetContract({ asset: SRUSD })).setTimeout(60).build();
      tx = await server.prepareTransaction(tx);
      tx.sign(issuer);
      const sent = await server.sendTransaction(tx);
      let st = await server.getTransaction(sent.hash);
      for (let i = 0; i < 20 && st.status === "NOT_FOUND"; i++) { await new Promise((r) => setTimeout(r, 1500)); st = await server.getTransaction(sent.hash); }
      out.steps.push({ deploySAC: sent.hash, status: st.status });
    } catch (e) {
      out.steps.push({ deploySAC: "skipped or exists", note: String(e.message || e).slice(0, 300) });
    }
  }
  out.balances = { payTo: await balances(payto.publicKey()), facilitator: await balances(fac.publicKey()), agent: await balances(agent.publicKey()) };
  return out;
}
