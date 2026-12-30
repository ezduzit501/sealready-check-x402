# AGENTS.md: SealReady Check via x402

For judges and coding agents verifying this Stellar Hacks: Full Orbit submission.

## How to run

```bash
npm ci
npm test        # 26 tests, no env vars, no keys
npm start       # http://localhost:3000 (paid endpoint needs .env, see .env.example)
```

No-setup path: https://sealready-check-x402.vercel.app, press **Run the AI agent**.

Environment variables: none for tests. The paid endpoint and the demo agent need Stellar TESTNET keys from `.env.example`. Never use mainnet keys. Never commit `.env`.

## Stellar proof

x402 settlements on `stellar:testnet`, USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, payTo `GBVNC4VAYKECS4MZ5YFY4KH5MYDZYPT6MLCUZP7KJDZNSNYLYMALXTI2`. Transaction hashes are in README.md under "Verify on-chain". Latest: `GET https://sealready-check-x402.vercel.app/api/recent`.

## Honest limits

Testnet only. Informational screening, not legal advice. Three states. No users or partners claimed.
