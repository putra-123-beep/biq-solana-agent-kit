# Proof of paid call (Blockchain IQ Happy Holidays Build Contest, Slot 1)

## Successful paid call

- **Resource:** `GET https://www.blockchainiq.co/api/x402/v1/brief` — $0.01 USDC
- **When:** 2026-12-07 ~04:32:47 UTC (data `asOf` in the response)
- **Paid from:** `Fr6XsBjtHRNqBB3oKiFHTViezpscLnTBNKdNdQWDvAFB` (throwaway test wallet)
- **Paid to:** Blockchain IQ `HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu`
  (USDC ATA `125cp4PdbGujPCwuvHE8FQPfgnvgZAjmYhnZWS8YWvZd`)
- **Tx hash:** `2Pw4nrEQcrLxngXSeKNnRsf3qH8vhVTUMvq1DwPbtj6MjwEff9j9vYGUHXhhFaiVqjpg2b6Y3NwWDZ7euGun5qW2`
- **Explorer:** https://explorer.solana.com/tx/2Pw4nrEQcrLxngXSeKNnRsf3qH8vhVTUMvq1DwPbtj6MjwEff9j9vYGUHXhhFaiVqjpg2b6Y3NwWDZ7euGun5qW2
- **Slot:** 478452773 · **Amount:** 0.01 USDC · **Fee payer:** facilitator `BENrLoUbndxoNMUS5JXApGMtNykLjFXXixMtpDwDR9SP`
- **Returned data:** real brief — BTC $47k–$51k range, ETH, SOL, XRP with
  24h/7d/30d moves, 48h events, risk flags; rendered by `npm run brief`
  into the Markdown morning brief (see README).

## Second settlement in the same window

- **Tx hash:** `2osBVNJ5k3ujwZ1jW3dnJHoZAvkR8aFZ3JQJDtPqFNVRdVxBCXuF9j1NZ23WN6R9us9aWHozRVNh8B4SftoDwR9b`
- **Explorer:** https://explorer.solana.com/tx/2osBVNJ5k3ujwZ1jW3dnJHoZAvkR8aFZ3JQJDtPqFNVRdVxBCXuF9j1NZ23WN6R9us9aWHozRVNh8B4SftoDwR9b
- **Slot:** 478452761 · **Amount:** 0.01 USDC, same payer → same recipient.
- This is the late settlement of the immediately preceding attempt, which
  the server had answered with HTTP 402 `{}` after ~50s even though its
  payment was valid. It landed on-chain 3 seconds before the successful
  call's own settlement. No retry was issued while it was unsettled —
  the balance/explorer check before retrying showed no settlement yet.

## Spend ledger for this slot (test wallet Fr6X…)

| When (UTC) | What | USDC |
|---|---|---|
| 04:21:05 / :20 / :26 | `wrapFetchWithPayment` triple-charge, one `npm run brief` | $0.03 |
| 04:28:10 | Hand-rolled single-payload attempt, server answered 402 `{}` but payment settled (`4qQaV2pY…`) | $0.01 |
| 04:32:45 / :48 | 402'd attempt settling late (`2osBVNJ5…`) + successful call (`2Pw4nrEQ…`) | $0.02 |
| **Total** | | **$0.06** |

The $0.06 is ~$0.01 over the ~$0.05 test budget, entirely from
server-side behavior (the stock wrapper's recovery re-payments, and a
402'd attempt settling late) — not from client retries: every retry was
preceded by a balance/explorer check, and the client creates exactly one
payment payload per call with no auto-retry. The opt-in paid test
(`tests/paid.test.ts`) asserts an exact 0.01 USDC debit per call, so any
repeat of this server behavior fails loudly instead of silently.

## How to reproduce (from a clean clone)

```bash
git clone https://github.com/putra-123-beep/biq-solana-agent-kit.git
cd biq-solana-agent-kit
npm install
export SOLANA_KEYPAIR_PATH=/path/to/keypair.json   # funded with ~$0.05 USDC + a little SOL
npm run brief   # one paid $0.01 call -> Markdown morning brief + tx link on stderr
```

Note: the BIQ server intermittently answers HTTP 402 `{}` for a valid
payload (observed 2 of ~5 attempts across slots). If that happens, check
the wallet balance and the explorer before retrying — the payment may
settle late.
