// A minimal autonomous agent client for SealReady Check.
// It calls the paid endpoint, reads the 402 Payment Required challenge, decides whether the
// price is within its budget, signs a Stellar (Soroban) USDC transfer authorization with its
// own testnet key, retries with the PAYMENT-SIGNATURE header, and returns the result plus the
// on-chain settlement receipt. Every step is recorded so a human can audit what the agent did.
import { x402Client, x402HTTPClient } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";

export async function runAgent({ baseUrl, query, secret, network = "stellar:testnet", rpcUrl, maxAtomic = 1_000_000 }) {
  const t0 = Date.now();
  const steps = [];
  const log = (label, detail) => steps.push({ t: Date.now() - t0, label, detail });

  const signer = createEd25519Signer(secret, network);
  const client = new x402Client().register("stellar:*", new ExactStellarScheme(signer, rpcUrl ? { url: rpcUrl } : undefined));
  const http = new x402HTTPClient(client);
  const url = `${baseUrl.replace(/\/$/, "")}/api/check?${new URLSearchParams(query).toString()}`;

  log("Agent calls the paid API", { url, agent: signer.address });
  const first = await fetch(url);
  if (first.status !== 402) {
    const body = await first.text();
    log(`Unexpected status ${first.status}`, body.slice(0, 500));
    return { ok: false, steps, error: `expected 402, got ${first.status}`, durationMs: Date.now() - t0 };
  }
  const required = http.getPaymentRequiredResponse((n) => first.headers.get(n), await first.json().catch(() => undefined));
  const req = required.accepts?.[0] || {};
  log("402 Payment Required", { scheme: req.scheme, network: req.network, amount: req.amount, asset: req.asset, payTo: req.payTo });

  if (Number(req.amount) > maxAtomic) {
    log("Agent refuses: price is over its budget", { amount: req.amount, budget: maxAtomic });
    return { ok: false, steps, error: "price over budget", durationMs: Date.now() - t0 };
  }
  log("Agent checks the price against its budget", { amount: req.amount, budget: String(maxAtomic), decision: "pay" });

  const payload = await client.createPaymentPayload(required);
  log("Agent signs a Soroban auth entry for the token transfer", { payer: signer.address, bytes: String(payload?.payload?.transaction || "").length });

  const headers = http.encodePaymentSignatureHeader(payload);
  const paid = await fetch(url, { headers });
  const text = await paid.text();
  let settle;
  try { settle = http.getPaymentSettleResponse((n) => paid.headers.get(n)); } catch { settle = undefined; }
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 1000) }; }
  if (paid.status !== 200) {
    log(`Payment not accepted (${paid.status})`, body);
    return { ok: false, steps, error: `paid request failed with ${paid.status}`, body, durationMs: Date.now() - t0 };
  }
  log("Facilitator settled the payment on Stellar testnet", settle);
  log("200 OK: eligibility result delivered", { verdict: body?.result?.verdict, state: body?.result?.state });
  return {
    ok: true,
    steps,
    result: body.result,
    settlement: settle && {
      transaction: settle.transaction,
      payer: settle.payer,
      network: settle.network,
      explorer: settle.transaction ? `https://stellar.expert/explorer/testnet/tx/${settle.transaction}` : undefined,
    },
    durationMs: Date.now() - t0,
  };
}
