// Runtime configuration. Testnet only. All secrets come from environment variables.
import { USDC_TESTNET_ADDRESS } from "@x402/stellar";

export const NETWORK = "stellar:testnet";
export const RPC_URL = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
export const HORIZON_URL = process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
export const EXPLORER_TX = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;
export const EXPLORER_ACCOUNT = (a) => `https://stellar.expert/explorer/testnet/account/${a}`;
export const EXPLORER_CONTRACT = (c) => `https://stellar.expert/explorer/testnet/contract/${c}`;

// Price: $0.02 per check. Default asset is Circle's testnet USDC Stellar Asset Contract.
// If PRICE_ASSET_CONTRACT is set (a SEP-41 token / SAC), the price is charged in that token instead.
export const PRICE_USD = process.env.PRICE_USD || "$0.02";
export const PRICE_ASSET_CONTRACT = process.env.PRICE_ASSET_CONTRACT || "";
export const PRICE_ASSET_CODE = process.env.PRICE_ASSET_CODE || (PRICE_ASSET_CONTRACT ? "SRUSD" : "USDC");
export const PRICE_ATOMIC = process.env.PRICE_ATOMIC || "200000"; // 0.02 with 7 decimals
export const ASSET_CONTRACT = PRICE_ASSET_CONTRACT || USDC_TESTNET_ADDRESS;

export const PAY_TO = process.env.PAYTO_PUBLIC || "";
export const FACILITATOR_SECRET = process.env.FACILITATOR_SECRET || "";
export const FACILITATOR_URL = process.env.FACILITATOR_URL || ""; // optional remote facilitator
export const AGENT_SECRET = process.env.AGENT_SECRET || "";

export function priceSpec() {
  if (PRICE_ASSET_CONTRACT) {
    return { amount: PRICE_ATOMIC, asset: PRICE_ASSET_CONTRACT, extra: {} };
  }
  return PRICE_USD;
}
