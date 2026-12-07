/**
 * Payment guard — the security core of this kit.
 *
 * Before ANY signature is produced, the x402 client runs this check on the
 * server's payment requirements (via `x402Client.onBeforePaymentCreation`).
 * Anything that does not match the expected Blockchain IQ quote EXACTLY is
 * refused and the request fails WITHOUT paying.
 *
 * Rules (all must pass):
 *  1. Resource URL is one of the known Blockchain IQ resources in this kit.
 *  2. Network is Solana mainnet (CAIP-2), scheme is `exact`.
 *  3. Asset is the USDC mint, recipient is Blockchain IQ's payTo.
 *  4. Amount is a positive integer <= the resource's catalog price cap.
 *  5. Validity window (maxTimeoutSeconds) is short (<= 300s) when present.
 *  6. No split payees (extra.splits) — single recipient only.
 *  7. If a feePayer is advertised it must be Blockchain IQ's known one.
 *
 * The guard is a pure function so it is unit-testable without a wallet.
 * The package NEVER holds a private key: the signer is injected by the
 * caller (see client.ts) and only ever signs what the guard approved.
 */

import {
  BIQ_FEE_PAYER,
  BIQ_PAY_TO,
  EXPECTED_SCHEME,
  MAX_TIMEOUT_SECONDS,
  SOLANA_NETWORK,
  USDC_MINT,
  resourceForUrl,
  type BiqResource,
} from "./constants.js";

export class PaymentGuardError extends Error {
  constructor(reason: string) {
    super(`Payment guard refused: ${reason}`);
    this.name = "PaymentGuardError";
  }
}

/** Minimal shape of x402 v2 PaymentRequirements we actually inspect. */
export interface PaymentRequirementsLike {
  scheme?: string;
  network?: string;
  amount?: string;
  asset?: string;
  payTo?: string;
  maxTimeoutSeconds?: number;
  extra?: Record<string, unknown> | null;
}

/**
 * Validate one set of payment requirements for one known resource.
 * Returns the matched resource on success, throws PaymentGuardError otherwise.
 */
export function validatePaymentRequirements(
  req: PaymentRequirementsLike,
  resourceUrl: string,
): BiqResource {
  const resource = resourceForUrl(resourceUrl);
  if (!resource) {
    throw new PaymentGuardError(`unknown resource URL: ${resourceUrl}`);
  }
  if (req.network !== SOLANA_NETWORK) {
    throw new PaymentGuardError(
      `wrong network: ${req.network ?? "missing"} (expected ${SOLANA_NETWORK})`,
    );
  }
  if (req.scheme !== EXPECTED_SCHEME) {
    throw new PaymentGuardError(
      `wrong scheme: ${req.scheme ?? "missing"} (expected ${EXPECTED_SCHEME})`,
    );
  }
  if (req.asset !== USDC_MINT) {
    throw new PaymentGuardError(
      `wrong asset: ${req.asset ?? "missing"} (expected USDC ${USDC_MINT})`,
    );
  }
  if (req.payTo !== BIQ_PAY_TO) {
    throw new PaymentGuardError(
      `wrong recipient: ${req.payTo ?? "missing"} (expected ${BIQ_PAY_TO})`,
    );
  }
  let amount: bigint;
  try {
    if (typeof req.amount !== "string" || !/^\d+$/.test(req.amount)) {
      throw new Error("not a non-negative integer string");
    }
    amount = BigInt(req.amount);
  } catch {
    throw new PaymentGuardError(`invalid amount: ${String(req.amount)}`);
  }
  const cap = BigInt(resource.maxAmountAtomic);
  if (amount <= 0n) {
    throw new PaymentGuardError(`amount must be positive, got ${req.amount}`);
  }
  if (amount > cap) {
    throw new PaymentGuardError(
      `amount ${req.amount} exceeds cap ${resource.maxAmountAtomic} atomic USDC ` +
        `for ${resource.id} ($${resource.priceUsd})`,
    );
  }
  if (
    req.maxTimeoutSeconds !== undefined &&
    (typeof req.maxTimeoutSeconds !== "number" ||
      req.maxTimeoutSeconds <= 0 ||
      req.maxTimeoutSeconds > MAX_TIMEOUT_SECONDS)
  ) {
    throw new PaymentGuardError(
      `maxTimeoutSeconds out of range: ${req.maxTimeoutSeconds} (max ${MAX_TIMEOUT_SECONDS})`,
    );
  }
  const extra = req.extra ?? {};
  if (extra && typeof extra === "object") {
    const splits = (extra as Record<string, unknown>).splits;
    if (Array.isArray(splits) && splits.length > 0) {
      throw new PaymentGuardError(
        `split payees are not allowed (${splits.length} split(s) advertised)`,
      );
    }
    const feePayer = (extra as Record<string, unknown>).feePayer;
    if (
      feePayer !== undefined &&
      feePayer !== null &&
      feePayer !== BIQ_FEE_PAYER
    ) {
      throw new PaymentGuardError(`unexpected feePayer: ${String(feePayer)}`);
    }
  }
  return resource;
}

/** Format atomic USDC as a dollar string, e.g. "10000" -> "$0.01". */
export function atomicUsdcToUsd(amountAtomic: string): string {
  return `$${(Number(amountAtomic) / 1_000_000).toFixed(2)}`;
}
