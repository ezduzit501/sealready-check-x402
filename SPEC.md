# SealReady Check (x402 on Stellar) — internal build spec

Layout:
- api/index.js        Express app (Vercel function). Routes below. (lead)
- lib/eligibility.js  Pure rules engine, ESM, no deps. (helper A)
- lib/x402.js         x402 resource server + in-process facilitator wiring. (lead)
- lib/agent.js        Agent client: hits /api/check, gets 402, pays, retries. (lead)
- agent/cli.mjs       CLI wrapper around lib/agent.js. (lead)
- public/index.html   Demo page, static, vanilla JS, no build step. (helper B)
- README.md           (helper B drafts, lead finalizes)

## lib/eligibility.js contract
export const RULES_VERSION = "2026-12-29";
export const SUPPORTED_STATES = ["AR","TX","AZ"];
export function describeInputs(): object   // JSON-schema-ish list of accepted query fields with allowed values
export function checkEligibility(input): Result

input (all strings from query params; engine must coerce/validate):
  state: "AR"|"TX"|"AZ"  (required)
  level: "misdemeanor"|"felony"|"violation"  (required)
  outcome: "convicted"|"dismissed"|"acquitted"|"deferred"|"not_charged"   (required)
  years: number of whole years since sentence/probation/deferred period was fully completed (or since arrest/dismissal) (required)
  completed: "yes"|"no"  sentence, probation, fines all done
  pending: "yes"|"no"    any pending criminal charges now
  category: "none"|"violent"|"sex"|"dwi"|"family_violence"|"other_excluded"  (default none)
  felony_class?: string optional (e.g. AR "Class D", TX "state jail", AZ "class 6")

Result:
{
  ok: true,
  state, rulesVersion,
  verdict: "likely_eligible"|"possibly_eligible"|"likely_not_eligible"|"needs_review",
  remedy: string                 // e.g. "Arkansas sealing (Comprehensive Criminal Record Sealing Act of 2013)"
  waitingPeriod: { requiredYears: number|null, metYears: number, met: boolean|null },
  reasons: string[],             // plain-English, one line each
  blockers: string[],
  nextSteps: string[],           // generic, e.g. "Get your official criminal history", "File the petition in the court of conviction"
  citations: [{ label, url }],   // primary sources only: state legislature statute pages or state court/agency pages
  disclaimer: "Informational screening only. Not legal advice. Not a government or court service. ..."
}
On bad input: { ok:false, error:"...", field:"..." } (never throw).

## HTTP API
GET /api/info            free. price, network, asset, payTo, facilitator, inputs schema, example URLs.
GET /api/check?...       x402-protected ($0.02 USDC, stellar:testnet, scheme exact). Returns 402 with PAYMENT-REQUIRED header first.
                         After payment: 200 JSON { result: <Result>, receipt: { network, payer, transaction, explorer } }
GET /api/demo?...        free. Runs the server-side demo AI agent (its own testnet wallet) against /api/check end to end.
                         Returns { steps:[{t, label, detail}], result, settlement:{ transaction, payer, network, explorer }, durationMs }
GET /api/recent          free. Last ~10 settled payments to payTo from Horizon: [{hash, created_at, explorer}]
Explorer link format: https://stellar.expert/explorer/testnet/tx/<hash>
