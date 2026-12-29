# SealReady Check

A pay-per-request API on Stellar. An AI agent asks whether a person may be eligible to seal or expunge a criminal record in Arkansas, Texas or Arizona. The API answers `402 Payment Required`, the agent pays $0.02 in testnet USDC over x402, and gets back a plain-English screening result plus the Stellar transaction hash.

No account. No API key. No subscription. One HTTP call per check.

Built for **Stellar Hacks: Full Orbit**.

> Informational screening only. Not legal advice. Not a government or court service. Testnet only. No real money moves.

## Why

People coming home from prison or jail often pay $300 to $1,500+ for a consultation just to learn **if** they qualify to clear a record. Many never find out, so the record keeps blocking jobs and housing long after the sentence ended.

The first question ("am I even in the right lane?") is rules-based. Software can answer it in seconds and point to the statute.

The people who could ask that question for someone are already agents and tools: legal-aid chatbots, reentry case managers' software, job-placement platforms. They don't want another vendor account, contract or monthly plan for a lookup they run now and then. x402 lets them pay per check, in the same request, with a stablecoin. Stellar makes a 2 cent payment practical.

SealReady (https://sealready.online) is a real reentry product. This project exposes its screening logic as a machine-payable API.

## How it works

```mermaid
sequenceDiagram
    autonumber
    participant Agent as AI agent (x402 client)
    participant API as SealReady Check API
    participant Fac as x402 facilitator
    participant Stellar as Stellar testnet

    Agent->>API: GET /api/check?state=AR&level=...
    API-->>Agent: 402 Payment Required + PAYMENT-REQUIRED (price, payTo, asset, network)
    Note over Agent: Signs a Soroban authorization entry<br/>for a USDC SAC transfer to payTo
    Agent->>API: GET /api/check?... + PAYMENT-SIGNATURE
    API->>Fac: verify(payment, requirements)
    Fac-->>API: valid
    API->>Fac: settle(payment)
    Fac->>Stellar: Submit transaction (fees sponsored by facilitator)
    Stellar-->>Fac: Transaction hash
    Fac-->>API: settled (tx hash, payer)
    API-->>Agent: 200 OK + screening result + PAYMENT-RESPONSE (tx hash)
```

1. The agent calls `/api/check` with the case facts as query params.
2. The API replies `402` with a `PAYMENT-REQUIRED` header (base64 JSON) that names the price, the asset, the `payTo` account and the network `stellar:testnet`.
3. The agent's x402 client signs a Soroban authorization entry for a `transfer` on the USDC Stellar Asset Contract.
4. The agent retries the same request with a `PAYMENT-SIGNATURE` header.
5. The API asks the facilitator to verify and settle. The facilitator builds and submits the transaction to Stellar testnet and pays the network fee.
6. The API runs the rules engine and returns `200` with the result. The `PAYMENT-RESPONSE` header and the JSON `receipt` carry the transaction hash.

## Stellar tech used

- **x402 on Stellar.** Stellar became a supported x402 network in 2026. This project uses the `stellar:testnet` network id.
- **`@x402/stellar` exact scheme.** Client side: `ExactStellarScheme` from `@x402/stellar/exact/client` with `createEd25519Signer`. Server side: the matching server and facilitator schemes.
- **Soroban authorization entries.** The payer signs an auth entry for the token transfer instead of a full transaction, so the facilitator can wrap and submit it.
- **USDC Stellar Asset Contract (SAC) on testnet.** Payment is a SAC `transfer` of USDC to the API's `payTo` account.
- **Stellar RPC.** Used to simulate, submit and confirm the Soroban transaction.
- **Horizon.** Used by `/api/recent` to list the latest settled payments to `payTo`.
- **Sponsored fees.** The facilitator pays the XLM network fee, so the paying agent only needs USDC.

## Live demo

- Demo page: `LIVE_URL`
- API info (free): `LIVE_URL/api/info`
- See the raw 402: `LIVE_URL/api/check?state=AR&level=misdemeanor&outcome=convicted&years=3&completed=yes&pending=no&category=none`

The demo page has a button that runs a server-side AI agent with its own testnet wallet against the paid endpoint and shows each step, from the `402` to the settled transaction.

## Verify on-chain

| What | Value |
| --- | --- |
| Network | `stellar:testnet` |
| USDC SAC (testnet) | TBD |
| payTo account | TBD |
| Demo agent account | TBD |
| Example settled tx | TBD (https://stellar.expert/explorer/testnet/tx/TBD) |
| Example settled tx | TBD |

Every paid check produces a real testnet transaction. Open the hash on stellar.expert to see the USDC transfer to `payTo`.

## API reference

Base URL: `LIVE_URL`. All responses are JSON.

### `GET /api/info` (free)

Price, network, asset, `payTo`, facilitator, the accepted input schema and example URLs.

### `GET /api/check` (paid, $0.02 USDC, `stellar:testnet`, scheme `exact`)

First call returns `402` with a `PAYMENT-REQUIRED` header. After payment returns:

```json
{
  "result": { "...": "see Result below" },
  "receipt": { "network": "stellar:testnet", "payer": "G...", "transaction": "<hash>", "explorer": "https://stellar.expert/explorer/testnet/tx/<hash>" }
}
```

Query params (all strings):

| Param | Required | Values |
| --- | --- | --- |
| `state` | yes | `AR`, `TX`, `AZ` |
| `level` | yes | `misdemeanor`, `felony`, `violation` |
| `outcome` | yes | `convicted`, `dismissed`, `acquitted`, `deferred`, `not_charged` |
| `years` | yes | whole years since the sentence, probation or deferred period was fully completed (or since arrest or dismissal) |
| `completed` | no | `yes`, `no` (sentence, probation and fines all done) |
| `pending` | no | `yes`, `no` (any pending criminal charges now) |
| `category` | no | `none` (default), `violent`, `sex`, `dwi`, `family_violence`, `other_excluded` |
| `felony_class` | no | free text, for example AR `Class D`, TX `state jail`, AZ `class 6` |

Result:

```json
{
  "ok": true,
  "state": "AR",
  "rulesVersion": "2026-12-29",
  "verdict": "likely_eligible | possibly_eligible | likely_not_eligible | needs_review",
  "remedy": "Arkansas sealing (Comprehensive Criminal Record Sealing Act of 2013)",
  "waitingPeriod": { "requiredYears": 0, "metYears": 3, "met": true },
  "reasons": ["..."],
  "blockers": ["..."],
  "nextSteps": ["Get your official criminal history", "..."],
  "citations": [{ "label": "...", "url": "..." }],
  "disclaimer": "Informational screening only. Not legal advice. Not a government or court service. ..."
}
```

Bad input returns `{ "ok": false, "error": "...", "field": "..." }`.

### `GET /api/demo` (free)

Same query params as `/api/check`. Runs the server-side demo agent end to end and returns:

```json
{
  "steps": [{ "t": 0, "label": "402 Payment Required", "detail": "..." }],
  "result": { "...": "Result" },
  "settlement": { "transaction": "<hash>", "payer": "G...", "network": "stellar:testnet", "explorer": "https://stellar.expert/explorer/testnet/tx/<hash>" },
  "durationMs": 0
}
```

### `GET /api/recent` (free)

Last ~10 settled payments to `payTo`, read from Horizon: `[{ "hash", "created_at", "explorer" }]`.

### Agent client (Node, illustrative)

```js
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";

const signer = createEd25519Signer(process.env.STELLAR_SECRET, "stellar:testnet");
const client = new x402Client().register("stellar:*", new ExactStellarScheme(signer));
const fetchWithPay = wrapFetchWithPayment(fetch, client);

const res = await fetchWithPay("LIVE_URL/api/check?state=AR&level=misdemeanor&outcome=convicted&years=3&completed=yes&pending=no");
console.log(await res.json());
```

## Run locally

Requires Node 22.12 or newer.

```bash
npm install
cp .env.example .env   # TODO-LEAD: list the env vars (payTo, facilitator key, demo agent secret, RPC/Horizon URLs)
node scripts/TODO-LEAD.mjs   # TODO-LEAD: create and fund testnet accounts, add USDC trustlines
npm run dev                  # TODO-LEAD: confirm the start script
```

Run the agent from the command line:

```bash
node agent/cli.mjs --state AR --level misdemeanor --outcome convicted --years 3   # TODO-LEAD: confirm flags
```

Run the tests:

```bash
npm test   # TODO-LEAD
```

## Eligibility rules and sources

TODO-LEAD: fill from `lib/eligibility.js` (rules version `2026-12-29`). One short paragraph per state (Arkansas, Texas, Arizona) with the remedy, the main waiting periods, the main exclusions, and links to primary sources only (state legislature statute pages or state court and agency pages).

The rules engine is a pure function with no dependencies. It never throws. It returns `needs_review` when the facts don't fit a clear rule.

## Safety and limits

- **Informational screening only.** Not legal advice. A result is a starting point for a conversation with a lawyer or legal-aid office, not a decision.
- **Not a government or court service.** Not affiliated with any court, state agency or bar. The page and API are built to not look official.
- **Testnet only.** All payments use testnet USDC on `stellar:testnet`. No real money moves.
- **No PII stored.** The API takes only case facts (no names, dates of birth or case numbers) and logs no inputs.
- **Rules change.** Statutes get amended. Every result carries a `rulesVersion` and citations so a reader can check the source.
- **Three states.** Arkansas, Texas and Arizona only for now.

## Roadmap

- More states.
- Gasless onboarding (MPP) for people and small orgs that don't hold XLM.
- Attorney-referral bounty: an agent can pay to route a likely-eligible person to a participating attorney or legal-aid office.
- Mainnet launch with real USDC.

## Team

- **James Hensley**, founder, SealReady. U.S. Army veteran. Builds justice tech for people coming home.
- **Reclaimed Ventures LLC**, Conway, Arkansas.

## License

MIT. See [LICENSE](LICENSE).
