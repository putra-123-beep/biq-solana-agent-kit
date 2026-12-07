#!/usr/bin/env node
/**
 * `npm run brief` — morning brief CLI.
 *
 * Makes exactly ONE paid call ($0.01) to the Blockchain IQ /brief resource
 * and prints the Markdown digest. Flags:
 *   --event-risk    pay $0.05 for the event-risk report instead (raw JSON)
 *   --stablecoins   pay $0.02 for the USDC/EURC snapshot instead (raw JSON)
 *   --json          print the raw paid payload as JSON instead of the digest
 *
 * Wallet: SOLANA_KEYPAIR_PATH (keypair JSON file) or BIQ_WALLET
 * (keypair file path or base58 secret). The secret is never printed.
 */
import { createBiqFetch, loadSignerFromEnv, paidGet } from "./client.js";
import { formatMorningBrief } from "./format.js";
import { parseMarketBrief } from "./types.js";
import { BIQ_RESOURCES } from "./constants.js";

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const resourceId = args.has("--event-risk")
    ? "event-risk"
    : args.has("--stablecoins")
      ? "stablecoins"
      : "brief";
  const asJson = args.has("--json");
  const resource = BIQ_RESOURCES[resourceId];

  const signer = await loadSignerFromEnv();
  // eslint-disable-next-line no-console
  console.error(
    `Paying ${resource.priceUsd.toFixed(2)} USDC on Solana for ` +
      `Blockchain IQ /${resourceId} as ${signer.address} ...`,
  );
  const fetchWithPayment = createBiqFetch(signer);
  const result = await paidGet(resourceId, fetchWithPayment);

  // eslint-disable-next-line no-console
  console.error(
    `Paid ${resource.priceUsd.toFixed(2)} USDC. ` +
      `Tx: ${result.txSignature ?? "(no tx signature in payment receipt)"}`,
  );
  if (result.txSignature) {
    // eslint-disable-next-line no-console
    console.error(`Explorer: https://explorer.solana.com/tx/${result.txSignature}`);
  }

  if (asJson || resourceId !== "brief") {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(result.data, null, 2));
    return;
  }
  const brief = parseMarketBrief(result.data);
  // eslint-disable-next-line no-console
  console.log(formatMorningBrief(brief));
}

main().catch((err: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`brief failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
