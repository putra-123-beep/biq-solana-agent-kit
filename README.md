# biq-solana-agent-kit

Solana Agent Kit plugin for [Blockchain IQ](https://www.blockchainiq.co) x402 paid market data — paid in USDC on Solana. Includes a **morning brief** formatter that turns the raw `$0.01` brief into a readable Markdown digest (coin moves, events in the next 48h, risk flags).

Built for the **Blockchain IQ Happy Holidays Build Contest** — Slot 1: Solana Agent Kit.

## What it does

| Action / tool | Resource | Cost |
|---|---|---|
| `getMarketBrief` | `GET /api/x402/v1/brief` — BTC/ETH/SOL/XRP prices + 24h/7d/30d moves, events 48h, risk flags | **$0.01** |
| `getEventRisk` | `GET /api/x402/v1/event-risk` — events scored for market impact | $0.05 |
| `getStablecoinSnapshot` | `GET /api/x402/v1/stablecoins` — Circle USDC/EURC snapshot | $0.02 |

Each action makes exactly **one** paid x402 call and returns structured data. `getMarketBrief` also returns a `digest` — a ready-to-read Markdown morning brief.

## Payment guard (read this before paying)

Before **any** signature is produced, the x402 client runs `validatePaymentRequirements` (`src/guard.ts`) via `onBeforePaymentCreation`. A quote is refused — no signature, no payment — unless **all** of these hold:

1. Resource URL is one of the three known Blockchain IQ resources above.
2. Network is Solana mainnet (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`), scheme is `exact`.
3. Asset is the USDC mint (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`).
4. Recipient is Blockchain IQ's `payTo` (`HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu`).
5. Amount is a positive integer **at or below the resource's catalog price** ($0.01 / $0.05 / $0.02).
6. Validity window `maxTimeoutSeconds` ≤ 300 when present; no split payees; advertised `feePayer`, if any, must be Blockchain IQ's known one.
7. The requirements selector only ever picks the Solana option — there is no EVM fallback.

There is **no auto-retry of paid calls**: the 402 flow in `src/client.ts` creates exactly **one** payment payload and presents it once. If the paid request fails, the error surfaces and the operator must check the wallet balance / explorer **before** any manual retry — the BIQ server sometimes answers HTTP 402 with an empty `{}` body even for a valid payload whose payment already settled on-chain (2 of 5 attempts in a sibling slot), so a blind retry would double-pay. This is deliberate — the stock `wrapFetchWithPayment` helper from `@x402/fetch` was tried first and **triple-charged a $0.01 brief call on 2026-12-07** (three distinct on-chain USDC transfers of $0.01 for one CLI run; wallet 0.30 → 0.27 USDC), apparently via its built-in recovery retry creating fresh payloads; a hand-rolled single-payload attempt the same day was charged exactly once (0.27 → 0.26 USDC). The opt-in paid test asserts the wallet is debited exactly 0.01 USDC per call, so any repeat of that behavior fails loudly.

The package **never holds a private key**. The signer is injected by the caller (see below) and only signs what the guard approved.

## Install

```bash
npm install biq-solana-agent-kit
# or from a clone:
git clone https://github.com/putra-123-beep/biq-solana-agent-kit.git
cd biq-solana-agent-kit
npm install
npm run build
```

Requires Node 20+.

## Use as a Solana Agent Kit plugin

```ts
import { SolanaAgentKit } from "solana-agent-kit";
import { createBiqPlugin, createBiqFetch, loadSignerFromEnv } from "biq-solana-agent-kit";

// Payment wallet is separate from the agent's main wallet on purpose.
const fetchWithPayment = createBiqFetch(await loadSignerFromEnv());

const agent = new SolanaAgentKit({ privateKey: process.env.AGENT_KEY!, rpcUrl: "https://api.mainnet-beta.solana.com" });
agent.use(createBiqPlugin({ fetchWithPayment }));

// Tools: getMarketBrief, getEventRisk, getStablecoinSnapshot
// (also available as LangChain / Vercel AI / OpenAI tools via
//  createLangchainTools / createSolanaTools / createOpenAITools)
```

Or let the plugin build the payment client lazily from the environment on first use:

```ts
agent.use(createBiqPlugin());
```

## Wallet setup

Set **one** of these (never commit them anywhere):

```bash
# Path to a keypair JSON file (array of 64 numbers, Solana CLI format)
export SOLANA_KEYPAIR_PATH=~/.config/solana/id.json

# ...or a keypair file path / base58 secret key
export BIQ_WALLET=~/.config/solana/id.json
```

Fund the wallet with a little USDC + SOL for fees (a brief costs $0.01 USDC + a tiny SOL transaction fee). The CLI prints the paying address before it pays.

## Morning brief CLI

```bash
npm run brief                 # 1 paid call ($0.01) -> Markdown digest
npm run brief -- --json       # same call, raw JSON payload
npm run brief:event-risk      # 1 paid call ($0.05) -> raw JSON
npm run brief:stablecoins     # 1 paid call ($0.02) -> raw JSON
```

Example output:

```markdown
# ☀️ Morning Brief — 2026-12-07

Mixed — average 24h move +0.21%.

## Coins
- **BTC** (#1) $82,655 ▲ +0.21% (24h) · ▼ -4.10% (7d) · ▼ -8.70% (30d)

## Events in the next 48h
- **2026-10-10 08:30** — Producer Price Index (PPI) (Macro) ★★★

## ⚠️ Risk flags
- 1 high-importance event in the next 48h: Producer Price Index (PPI) (2026-10-10 08:30 ET)

_Market data and analysis, not investment advice. Source: Blockchain IQ._
```

The CLI prints the payment transaction signature + a Solana Explorer link to stderr.

## Tests

```bash
npm test            # guard + parsing + formatting; free, no wallet needed
BIQ_PAID_TEST=1 npm run test:paid   # ONE real $0.01 /brief call (opt-in)
```

The paid test is skipped unless `BIQ_PAID_TEST=1` is set, so a clean clone never spends anything by default.

## Costs

| Call | API cost | Notes |
|---|---|---|
| `/brief` | $0.01 USDC | the morning brief |
| `/event-risk` | $0.05 USDC | optional |
| `/stablecoins` | $0.02 USDC | optional |

Plus a small SOL transaction fee per paid call (network fee, paid to Solana validators, not to Blockchain IQ).

## Project layout

```
src/
  constants.ts  known resources, payTo, caps (verified 2026-12-07)
  guard.ts      payment guard (pure, unit-tested)
  types.ts      response parsers
  format.ts     morning-brief Markdown formatter
  client.ts     x402 Solana client + signer loading (env-injected)
  plugin.ts     Solana Agent Kit plugin (3 actions)
  cli.ts        `npm run brief`
  index.ts      public exports
tests/
  guard.test.ts  guard accept/refuse matrix
  parse.test.ts  parsing (incl. live free sample) + formatting
  paid.test.ts   opt-in real $0.01 paid call
```

## Disclaimer

Market data and analysis, not investment advice. Data: Blockchain IQ.

## License

MIT
