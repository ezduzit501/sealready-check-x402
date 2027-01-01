# SealReady Check

A pay-per-request API on Stellar. An AI agent asks whether a person may be eligible to seal or expunge a criminal record in Arkansas, Texas or Arizona. The API answers `402 Payment Required`, the agent pays $0.02 in testnet USDC over x402, and gets back a plain-English screening result plus the Stellar transaction hash.

No account. No API key. No subscription. One HTTP call per check.

Built for **Stellar Hacks: Full Orbit**.

**Live:** https://sealready-check-x402.vercel.app  
**Status:** working end to end on Stellar testnet. Every paid check settles a real testnet USDC transfer in about 4 to 7 seconds.

> Informational screening only. Not legal advice. Not a government or court service. Testnet only. No real money moves.

## Judge quickstart (3 minutes)

1. **Live, no setup:** open https://sealready-check-x402.vercel.app, press **Run the AI agent**. You watch the 402, the payment and the settled Stellar transaction, then the result. It takes about 7 seconds.
2. **Tests, no keys:** `npm ci && npm test` runs 26 tests (rules engine, the x402 402 challenge, input guards, MCP handshake). No `.env` needed.
3. **Proof:** open any transaction in the table under "Verify on-chain", or `GET /api/recent` for the latest paid checks.
4. **Video:** https://youtu.be/uPaZJxLwkjM Secondary MP4: `demo-60s.mp4` in this repo is a captioned walkthrough of a real run on Dec 30, 2026.

## Why

People coming home from prison or jail often have to pay for a lawyer's consultation just to learn **if** they qualify to clear a record. Many never find out, so the record keeps blocking jobs and housing long after the sentence ended.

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
6. The API runs the rules engine and returns `200` with the result. The `PAYMENT-RESPONSE` header carries the transaction hash.
7. Anyone can prove a check was paid with `GET /api/receipt?tx=<hash>`, which reads the transfer back from Stellar.

If the input is invalid the handler answers `400` and the payment is not settled, so an agent never pays for a bad request.

## Stellar tech used

- **x402 on Stellar.** Stellar became a supported x402 network in 2026. This project uses the `stellar:testnet` network id.
- **`@x402/stellar` exact scheme.** Client side: `ExactStellarScheme` from `@x402/stellar/exact/client` with `createEd25519Signer`. Server side: the matching server and facilitator schemes.
- **Soroban authorization entries.** The payer signs an auth entry for the token transfer instead of a full transaction, so the facilitator can wrap and submit it.
- **USDC Stellar Asset Contract (SAC) on testnet.** Payment is a SAC `transfer` of USDC to the API's `payTo` account.
- **Stellar RPC.** Used to simulate, submit and confirm the Soroban transaction.
- **Horizon.** Used by `/api/recent` to list the latest settled payments to `payTo`.
- **Sponsored fees.** The facilitator pays the XLM network fee, so the paying agent only needs USDC.
- **Self-hosted x402 facilitator.** The API runs its own facilitator in-process (`x402Facilitator` from `@x402/core/facilitator` with `ExactStellarScheme` from `@x402/stellar/exact/facilitator`). Set `FACILITATOR_URL` to use a hosted facilitator instead.
- **Stellar DEX.** The demo agent got its testnet USDC by a path payment from XLM on the testnet order book (no faucet, no captcha), see the setup transaction below.
- **MCP.** `agent/mcp.mjs` turns the paid API into a tool for any MCP agent, with a per-session spending cap.

## Live demo

- Demo page: https://sealready-check-x402.vercel.app
- API info (free): https://sealready-check-x402.vercel.app/api/info
- See the raw 402: https://sealready-check-x402.vercel.app/api/check?state=AR&level=misdemeanor&outcome=convicted&years=3&completed=yes&pending=no&category=none
- Recent paid checks: https://sealready-check-x402.vercel.app/api/recent

The demo page has a button that runs a server-side AI agent with its own testnet wallet against the paid endpoint and shows each step, from the `402` to the settled transaction.

## Verify on-chain

| What | Value |
| --- | --- |
| Network | `stellar:testnet` |
| USDC Stellar Asset Contract (testnet) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| payTo account (receives payments) | [`GBVNC4VAYKECS4MZ5YFY4KH5MYDZYPT6MLCUZP7KJDZNSNYLYMALXTI2`](https://stellar.expert/explorer/testnet/account/GBVNC4VAYKECS4MZ5YFY4KH5MYDZYPT6MLCUZP7KJDZNSNYLYMALXTI2) |
| Facilitator account (pays fees, submits) | [`GCOXXTITG2HY4MLLRYGKDZDYP3UQ6ZZ7FH622JLUHUXOS6ESWMIHGDGQ`](https://stellar.expert/explorer/testnet/account/GCOXXTITG2HY4MLLRYGKDZDYP3UQ6ZZ7FH622JLUHUXOS6ESWMIHGDGQ) |
| Demo agent account (payer) | [`GAXQORYWJIMKS6DPJLUKLXESL7K26NCLRAQVOCDOBUY77DVGYFU4RCKM`](https://stellar.expert/explorer/testnet/account/GAXQORYWJIMKS6DPJLUKLXESL7K26NCLRAQVOCDOBUY77DVGYFU4RCKM) |
| Paid check, Arizona class 6 felony | [`e83ea21209d277fc60e79a20f43c6b2b9c9eef1ae4c7863ab2b154f88fa27746`](https://stellar.expert/explorer/testnet/tx/e83ea21209d277fc60e79a20f43c6b2b9c9eef1ae4c7863ab2b154f88fa27746) |
| Paid check, Arkansas misdemeanor | [`29c72e9de7e2804870e73b57faeb3dd5d2589846bef5e09d970f9d069d32de5e`](https://stellar.expert/explorer/testnet/tx/29c72e9de7e2804870e73b57faeb3dd5d2589846bef5e09d970f9d069d32de5e) |
| Paid check, Texas deferred misdemeanor | [`3fa3cb4f497f9e392d1fac779849c4f7f222d5a559b4b3cd158b5b82568b220b`](https://stellar.expert/explorer/testnet/tx/3fa3cb4f497f9e392d1fac779849c4f7f222d5a559b4b3cd158b5b82568b220b) |
| Paid check, Arkansas misdemeanor (Dec 30 re-check of the live demo) | [`012f623afda56ba6ed5267b49270c0c7ef820a63c055771812c4d38625a30c21`](https://stellar.expert/explorer/testnet/tx/012f623afda56ba6ed5267b49270c0c7ef820a63c055771812c4d38625a30c21) |
| Setup: agent buys testnet USDC with XLM on the DEX | [`5f1319534bc0a78adbf6c01b4d67f6096fee34515e95b574c3923d2218636580`](https://stellar.expert/explorer/testnet/tx/5f1319534bc0a78adbf6c01b4d67f6096fee34515e95b574c3923d2218636580) |

Check any of them through the API too: https://sealready-check-x402.vercel.app/api/receipt?tx=e83ea21209d277fc60e79a20f43c6b2b9c9eef1ae4c7863ab2b154f88fa27746

Every paid check produces a real testnet transaction. Open the hash on stellar.expert to see the USDC transfer to `payTo`.

## API reference

Base URL: `https://sealready-check-x402.vercel.app`. All responses are JSON.

### `GET /api/info` (free)

Price, network, asset, `payTo`, facilitator, the accepted input schema and example URLs.

### `GET /api/check` (paid, $0.02 USDC, `stellar:testnet`, scheme `exact`)

First call returns `402` with a `PAYMENT-REQUIRED` header. After payment returns:

```json
{ "result": { "...": "see Result below" }, "network": "stellar:testnet" }
```

The `PAYMENT-RESPONSE` header (base64 JSON) holds `{ "success": true, "transaction": "<hash>", "network": "stellar:testnet", "payer": "G..." }`.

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

### `GET /api/receipt?tx=<hash>` (free)

Reads the transaction from Horizon and confirms it moved at least the check price to `payTo`. Returns `{ "valid", "payer", "amount", "asset", "settledAt", "explorer" }`. A case worker or auditor can use it to prove a check was paid without trusting this server's logs.

### MCP tool

```json
{
  "mcpServers": {
    "sealready-check": {
      "command": "node",
      "args": ["/path/to/sealready-check-x402/agent/mcp.mjs"],
      "env": { "AGENT_SECRET": "S...testnet...", "SEALREADY_URL": "https://sealready-check-x402.vercel.app", "MAX_SPEND_USDC": "0.50" }
    }
  }
}
```

Tools: `sealready_check` (paid, pays by itself, refuses once the session cap is hit) and `sealready_budget` (free).

### Agent client (Node, illustrative)

```js
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";

const signer = createEd25519Signer(process.env.STELLAR_SECRET, "stellar:testnet");
const client = new x402Client().register("stellar:*", new ExactStellarScheme(signer));
const fetchWithPay = wrapFetchWithPayment(fetch, client);

const res = await fetchWithPay("https://sealready-check-x402.vercel.app/api/check?state=AR&level=misdemeanor&outcome=convicted&years=3&completed=yes&pending=no");
console.log(await res.json(), res.headers.get("PAYMENT-RESPONSE"));
```

## How to run

Requires Node 20 or newer. Tests and the rules engine need no environment variables and no keys. Only the paid endpoint and the demo agent need the testnet keys listed in `.env.example` (testnet only, never mainnet, never commit them).

```bash
npm ci
cp .env.example .env     # fill in Stellar TESTNET keys (see the comments in the file)
npm test                 # 26 tests: rules engine, x402 402 challenge, guards, MCP handshake
npm start                # http://localhost:3000
```

One-time testnet setup (Friendbot funding, USDC trustlines, and a DEX swap of testnet XLM into testnet USDC for the demo agent):

```
GET /api/setup?token=$SETUP_TOKEN&mode=usdc
```

`mode=custom` issues a test stablecoin and deploys its Stellar Asset Contract instead, for networks without USDC liquidity. Set `PRICE_ASSET_CONTRACT` to charge in it.

Run the agent from the command line against the live API or your local server:

```bash
AGENT_SECRET=S... node agent/cli.mjs https://sealready-check-x402.vercel.app \
  state=TX level=misdemeanor outcome=deferred years=3 completed=yes pending=no
```

Deploy: the repo deploys to Vercel as is (`api/index.js` is an Express function, `public/` is static). Set the variables from `.env.example` in the project.

### Code map

| Path | What it does |
| --- | --- |
| `lib/eligibility.js` | Rules engine. Pure function, no dependencies, never throws. |
| `lib/x402.js` | x402 paywall middleware and the in-process Stellar facilitator. |
| `lib/agent.js` | The agent: reads the 402, checks its budget, signs, pays, records every step. |
| `api/index.js` | HTTP API (Express on Vercel). |
| `agent/cli.mjs` | Agent from the terminal. |
| `agent/mcp.mjs` | MCP server with a spending cap. |
| `lib/setup.js` | Testnet account setup. |
| `public/index.html` | Demo page. |

## Eligibility rules and sources

Rules version `2026-12-29`. Distilled from primary sources (state legislatures, courts and agencies). Simplified on purpose: real eligibility depends on facts a court decides, so the engine leans toward `possibly_eligible` or `needs_review` when unsure, and never says a felony is `likely_eligible`.

- **Arkansas: sealing under the Comprehensive Criminal Record Sealing Act of 2013 (Ark. Code Ann. 16-90-1401 et seq.).** Most misdemeanors and violations can be sealed once the sentence, costs and restitution are done (16-90-1405). Some listed misdemeanors (for example negligent homicide, 3rd-degree domestic battering, misdemeanor DWI) wait 5 years. Felonies (16-90-1406) are limited to Class C, D, unclassified and certain drug offenses, with exclusions for Class Y, most Class A and B, sex offenses, violent felonies and anyone who served time in the Division of Correction. Dismissed and acquitted cases are generally sealable. Sources: Acts 1460 of 2013, 680 of 2019 and 341 of 2021 on arkleg.state.ar.us, and the Arkansas Crime Information Center uniform petition.
- **Texas: orders of nondisclosure (Gov't Code ch. 411, subch. E-1) and expunction (Code of Criminal Procedure ch. 55A).** Deferred adjudication: misdemeanors right after discharge (2 years for listed Penal Code chapters), felonies after 5 years. Some misdemeanor convictions qualify after 2 years. Family violence, sex offenses that require registration, murder, trafficking, stalking and several others never qualify (411.074). Expunction paths for dismissed or never-charged cases are returned as `needs_review` because the statute text could not be confirmed in time. Source: Texas Office of Court Administration, Overview of Orders of Nondisclosure (rev. Aug. 2026) on txcourts.gov.
- **Arizona: sealing under A.R.S. 13-911.** Dismissed, acquitted or never-charged: no waiting period. Convictions wait from discharge: 10 years for class 2 or 3 felonies, 5 years for class 4 to 6 felonies, 3 years for class 1 misdemeanors, 2 years for class 2 or 3 misdemeanors. Dangerous, serious, violent or aggravated offenses and several sex offenses are excluded (13-911(O)). Set aside under 13-905 is noted as an alternative. Source: azleg.gov.

The rules engine is a pure function with no dependencies. It never throws. It returns `needs_review` when the facts don't fit a clear rule.

## What is real, what is mocked, what is unfinished

- **Real:** every paid check settles a real USDC transfer on Stellar testnet through x402. The rules engine is real code with citations to primary sources.
- **Simplified:** the rules are a screening, not a legal decision. Texas expunction paths return `needs_review` because the statute text could not be confirmed in time. The engine never calls a felony `likely_eligible`.
- **Not built yet:** mainnet, more states, MPP onboarding, attorney referral. No users or partners are claimed.
- **Demo wallet:** the live demo button pays from a server-side testnet wallet, rate limited per visitor.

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

## Organizer checklist

- Public repo with full source: this repo. API in `api/`, rules engine and x402 code in `lib/`, agent and MCP tool in `agent/`, demo page in `public/`.
- Who it is for: AI agents and the tools behind legal-aid, reentry, and job-placement services that need a per-check record-sealing screening without a vendor account or subscription.
- How it works: see "How it works" and "API reference" above. The paid endpoint is `GET /api/check` at $0.02 testnet USDC on `stellar:testnet`.
- Stellar proof: USDC Stellar Asset Contract `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, payTo `GBVNC4VAYKECS4MZ5YFY4KH5MYDZYPT6MLCUZP7KJDZNSNYLYMALXTI2`, and settled paid-check transactions in "Verify on-chain" above.
- Live link: https://sealready-check-x402.vercel.app
- Video: `demo-60s.mp4` in this repo is a captioned walkthrough of a real run. YouTube: https://youtu.be/uPaZJxLwkjM (MP4 secondary).
- Unfinished or mocked: testnet only, Arkansas, Texas, and Arizona only, screening rules simplified, Texas expunction paths return `needs_review`, no mainnet, no users or partners claimed. See "What is real, what is mocked, what is unfinished" above.

## License

MIT. See [LICENSE](LICENSE).
