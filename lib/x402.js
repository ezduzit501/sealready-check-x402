// x402 wiring: resource server middleware + an in-process facilitator for Stellar testnet.
// The facilitator verifies the agent's signed Soroban authorization entry, then builds,
// signs (as fee payer) and submits the transaction to Stellar testnet.
import { paymentMiddlewareFromConfig } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { x402Facilitator } from "@x402/core/facilitator";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme as ServerScheme } from "@x402/stellar/exact/server";
import { ExactStellarScheme as FacilitatorScheme } from "@x402/stellar/exact/facilitator";
import { NETWORK, RPC_URL, PAY_TO, FACILITATOR_SECRET, FACILITATOR_URL, priceSpec } from "./config.js";
import { describeInputs } from "./eligibility.js";

let _facilitator;
export function localFacilitator() {
  if (_facilitator) return _facilitator;
  if (!FACILITATOR_SECRET) throw new Error("FACILITATOR_SECRET is not set");
  const signer = createEd25519Signer(FACILITATOR_SECRET, NETWORK);
  const f = new x402Facilitator().register(
    NETWORK,
    new FacilitatorScheme([signer], {
      rpcConfig: { url: RPC_URL },
      maxTransactionFeeStroops: 2_000_000,
    }),
  );
  _facilitator = {
    address: signer.address,
    verify: (p, r) => f.verify(p, r),
    settle: (p, r) => f.settle(p, r),
    getSupported: async () => f.getSupported(),
  };
  return _facilitator;
}

export function facilitatorClient() {
  return FACILITATOR_URL ? new HTTPFacilitatorClient({ url: FACILITATOR_URL }) : localFacilitator();
}

export function checkPaywall() {
  return paymentMiddlewareFromConfig(
    {
      "GET /api/check": {
        accepts: {
          scheme: "exact",
          price: priceSpec(),
          network: NETWORK,
          payTo: PAY_TO,
          maxTimeoutSeconds: 120,
        },
        description:
          "SealReady Check: informational record sealing / expunction / nondisclosure eligibility screen (AR, TX, AZ). Not legal advice.",
        mimeType: "application/json",
        extensions: {},
      },
    },
    facilitatorClient(),
    [{ network: NETWORK, server: new ServerScheme() }],
  );
}

export { describeInputs };
