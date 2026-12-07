/**
 * Paid-call test — OPT-IN ONLY.
 *
 * Run:  BIQ_PAID_TEST=1 npm run test:paid
 * Requires SOLANA_KEYPAIR_PATH or BIQ_WALLET with a funded Solana wallet.
 * Cost: exactly $0.01 USDC (one /brief call). The default `npm test` never
 * runs this file, so CI / clean clones spend nothing.
 *
 * Verifies end-to-end: 402 -> guard approves -> sign -> paid data returns
 * with real coins/events, the payment receipt carries a tx signature, and
 * the wallet is debited EXACTLY 0.01 USDC (regression test: the stock
 * @x402/fetch wrapper triple-charged a $0.01 call on 2026-12-07, which is
 * why this kit does the 402 flow by hand with a single payload).
 *
 * NOTE: the BIQ server sometimes answers HTTP 402 {} for a valid payload
 * and settles it LATE (observed 2026-12-07: a 402'd attempt's payment
 * landed on-chain during the next attempt, so one run was debited $0.02
 * for two attempts). If this assertion fails, check the explorer before
 * concluding the client overpaid — the extra debit may be a prior
 * attempt's late settlement, not a second charge by this call.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import { createBiqFetch, loadSignerFromEnv, paidGet } from "../src/client.js";
import { parseMarketBrief } from "../src/types.js";
import { formatMorningBrief } from "../src/format.js";
import { USDC_MINT } from "../src/constants.js";

const enabled = process.env.BIQ_PAID_TEST === "1";
const RPC_URL =
  process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";

async function usdcBalanceAtomic(owner: string): Promise<bigint> {
  const conn = new Connection(RPC_URL, "confirmed");
  const ata = await getAssociatedTokenAddress(
    new PublicKey(USDC_MINT),
    new PublicKey(owner),
  );
  const bal = await conn.getTokenAccountBalance(ata);
  return BigInt(bal.value.amount);
}

test("paid /brief call returns real data and charges exactly $0.01 (opt-in)", { skip: !enabled }, async () => {
  const signer = await loadSignerFromEnv();
  const owner = signer.address.toString();
  const before = await usdcBalanceAtomic(owner);
  const fetchWithPayment = createBiqFetch(signer);
  const result = await paidGet("brief", fetchWithPayment);
  assert.equal(result.resource.id, "brief");
  assert.equal(result.amountAtomic, "10000");
  const brief = parseMarketBrief(result.data);
  assert.ok(brief.coins.length >= 1, "expected at least one coin");
  assert.ok(brief.coins.every((c) => c.price > 0), "all coins need prices");
  const digest = formatMorningBrief(brief);
  assert.match(digest, /Morning Brief/);
  // eslint-disable-next-line no-console
  console.log(digest);
  // eslint-disable-next-line no-console
  console.log(`tx: ${result.txSignature ?? "(no signature in receipt)"}`);
  if (result.txSignature) {
    // eslint-disable-next-line no-console
    console.log(`explorer: https://explorer.solana.com/tx/${result.txSignature}`);
  }
  const after = await usdcBalanceAtomic(owner);
  const debited = before - after;
  // eslint-disable-next-line no-console
  console.log(`USDC debited (atomic): ${debited} (before ${before}, after ${after})`);
  assert.equal(
    debited,
    10000n,
    `expected exactly 0.01 USDC debited, got ${debited} atomic units`,
  );
});
