/**
 * x402 paid client for Blockchain IQ (Solana rail).
 *
 * Security model:
 *  - The signer is INJECTED by the caller via environment — this package
 *    never reads, stores, logs or transmits a private key. It only receives
 *    an already-constructed @solana/kit signer object.
 *  - Before any signature, the payment guard (guard.ts) runs inside
 *    `x402Client.onBeforePaymentCreation` and aborts on any mismatch.
 *  - The requirements selector ONLY accepts the Solana option; there is no
 *    EVM fallback, so funds can never leak onto another chain.
 *  - One authorization per call: the 402 flow in `createBiqFetch` creates
 *    exactly ONE payment payload and retries the request ONCE. There is no
 *    recovery retry and no retry loop — a failed paid call surfaces as an
 *    error, never as a silent second charge. (The stock
 *    `wrapFetchWithPayment` helper was tried first and triple-charged a
 *    $0.01 call on 2026-12-07; see createBiqFetch for details.)
 */

import { readFileSync } from "node:fs";
import bs58 from "bs58";
import {
  createKeyPairSignerFromBytes,
  createKeyPairSignerFromPrivateKeyBytes,
  type KeyPairSigner,
} from "@solana/kit";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { decodePaymentResponseHeader } from "@x402/fetch";
import { ExactSvmScheme, toClientSvmSigner } from "@x402/svm";
import {
  BIQ_BASE_URL,
  BIQ_RESOURCES,
  SOLANA_NETWORK,
  type BiqResource,
} from "./constants.js";
import {
  PaymentGuardError,
  validatePaymentRequirements,
} from "./guard.js";

export { PaymentGuardError };

/** A fetch-like function that pays for Blockchain IQ 402s (single-payment). */
export type BiqFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface PaidCallResult {
  /** Parsed JSON body of the paid resource. */
  data: unknown;
  /** Resource that was paid for. */
  resource: BiqResource;
  /** Amount actually authorized, in atomic USDC (e.g. "10000"). */
  amountAtomic: string;
  /** On-chain Solana signature of the payment, when the server reports it. */
  txSignature: string | null;
  /** Raw decoded PAYMENT-RESPONSE header (facilitator receipt). */
  paymentResponse: unknown;
}

/**
 * Load a Solana signer from the environment. Exactly one of:
 *  - SOLANA_KEYPAIR_PATH: path to a keypair JSON file (array of 64 numbers,
 *    the standard Solana CLI / web3.js format; a 32-number seed also works).
 *  - BIQ_WALLET: either a path to such a file, or a base58 secret key.
 *
 * The secret is used only to build the in-memory signer and is never logged.
 */
export async function loadSignerFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): Promise<KeyPairSigner> {
  let secret: Uint8Array | null = null;
  const keypairPath = env.SOLANA_KEYPAIR_PATH;
  const wallet = env.BIQ_WALLET;
  if (keypairPath) {
    secret = readKeypairFile(keypairPath);
  } else if (wallet) {
    try {
      // Path first (a base58 key never points at an existing file).
      secret = readKeypairFile(wallet);
    } catch {
      secret = bs58.decode(wallet.trim());
    }
  }
  if (!secret) {
    throw new Error(
      "No wallet configured: set SOLANA_KEYPAIR_PATH (keypair JSON file) " +
        "or BIQ_WALLET (keypair file path or base58 secret key).",
    );
  }
  if (secret.length === 64) return createKeyPairSignerFromBytes(secret);
  if (secret.length === 32) {
    return createKeyPairSignerFromPrivateKeyBytes(secret);
  }
  throw new Error(
    `Invalid secret key length: ${secret.length} bytes (expected 32 or 64).`,
  );
}

function readKeypairFile(path: string): Uint8Array {
  const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
  const arr: unknown =
    Array.isArray(raw) && raw.length > 0 && typeof raw[0] === "number"
      ? raw
      : (raw as { secretKey?: unknown })?.secretKey;
  if (!Array.isArray(arr)) {
    throw new Error(`Keypair file ${path} is not a JSON byte array.`);
  }
  return Uint8Array.from(arr as number[]);
}

/** Pick the Solana payment option; refuse to fall back to any other chain. */
function selectSolanaRequirements(
  _version: number,
  requirements: Array<{ network?: string }>,
): { network?: string } {
  const solana = requirements.find((r) => r.network === SOLANA_NETWORK);
  if (!solana) {
    throw new PaymentGuardError(
      "server offered no Solana payment option — refusing to pay on another chain",
    );
  }
  return solana as never;
}

/**
 * Build a fetch wrapper that pays for Blockchain IQ resources on Solana.
 * The guard hook runs before every signature.
 *
 * Single-payment flow (deliberate): this does NOT use
 * `wrapFetchWithPayment` from @x402/fetch. On 2026-12-07 that wrapper
 * charged ONE `npm run brief` call THREE times ($0.03 for a $0.01 brief:
 * three distinct on-chain USDC transfers, 04:21:05/20/26 UTC) — its
 * built-in "recovery" retry creates FRESH payment payloads after a
 * settle/verify hiccup, so each recovery is a new charge. This
 * implementation instead does the 402 flow by hand: exactly one
 * `createPaymentPayload` and exactly one paid retry per call, NO
 * auto-retry of any kind. If the server answers the paid retry with
 * 402 (observed: the BIQ server sometimes answers HTTP 402 with an
 * empty `{}` body even for a valid payload whose payment settled
 * on-chain — 2 of 5 attempts in the sibling Bankr slot), the call
 * fails loudly and the operator checks the wallet balance / explorer
 * BEFORE any manual retry, so an already-settled payment is never
 * paid twice.
 */
export function createBiqFetch(signer: KeyPairSigner) {
  const client = new x402Client(selectSolanaRequirements as never);
  client.register("solana:*", new ExactSvmScheme(toClientSvmSigner(signer)));
  client.onBeforePaymentCreation(async ({ paymentRequired, selectedRequirements }) => {
    const url = (paymentRequired as { resource?: { url?: string } }).resource
      ?.url;
    if (!url) throw new PaymentGuardError("402 response has no resource URL");
    validatePaymentRequirements(
      selectedRequirements as never,
      url,
    );
  });
  const http = new x402HTTPClient(client);

  const fetchWithSinglePayment: BiqFetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const first = await fetch(input, init);
    if (first.status !== 402) return first;

    const bodyText = await first.text().catch(() => "");
    let body: unknown;
    try {
      body = bodyText ? JSON.parse(bodyText) : undefined;
    } catch {
      body = undefined;
    }
    const paymentRequired = http.getPaymentRequiredResponse(
      (name: string) => first.headers.get(name),
      body as never,
    );
    // Extension hooks (none registered): returns null; kept for completeness.
    const hookHeaders = await http.handlePaymentRequired(paymentRequired, url);
    if (hookHeaders) {
      const hookRequest = new Request(url, init);
      for (const [key, value] of Object.entries(hookHeaders)) {
        hookRequest.headers.set(key, value as string);
      }
      const hookResponse = await fetch(hookRequest);
      if (hookResponse.status !== 402) return hookResponse;
      await hookResponse.text().catch(() => {});
    }

    // ONE authorization for this call. The guard above runs inside
    // createPaymentPayload and aborts on any mismatch — before signing.
    const payloadCreatedAt = Date.now();
    const paymentPayload = await client.createPaymentPayload(paymentRequired);
    if (process.env.BIQ_DEBUG === "1") {
      // eslint-disable-next-line no-console
      console.error(`[debug] payload created in ${Date.now() - payloadCreatedAt}ms`);
    }
    const paymentHeaders = http.encodePaymentSignatureHeader(paymentPayload);
    const retryRequest = new Request(url, init);
    for (const [key, value] of Object.entries(paymentHeaders)) {
      retryRequest.headers.set(key, value as string);
    }
    // Present the payment exactly once. No auto-retry: if the server
    // answers 402 here, the caller sees the error and must check the
    // wallet balance / explorer BEFORE any manual retry — the payment
    // may already have settled on-chain (the BIQ server sometimes
    // answers HTTP 402 {} for a valid, settled payload).
    const retryStartedAt = Date.now();
    const paidResponse = await fetch(retryRequest);
    if (process.env.BIQ_DEBUG === "1") {
      // eslint-disable-next-line no-console
      console.error(
        `[debug] paid retry -> HTTP ${paidResponse.status} in ${Date.now() - retryStartedAt}ms`,
      );
    }
    return paidResponse;
  };
  return fetchWithSinglePayment;
}

/** Extract a Solana tx signature from a decoded PAYMENT-RESPONSE, if present. */
function findTxSignature(value: unknown, depth = 0): string | null {
  if (depth > 4 || value === null || typeof value !== "object") return null;
  const rec = value as Record<string, unknown>;
  for (const key of ["txHash", "transactionHash", "signature", "txSignature"]) {
    const v = rec[key];
    if (typeof v === "string" && v.length >= 32) return v;
  }
  for (const v of Object.values(rec)) {
    const found = findTxSignature(v, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Perform ONE paid call to a known Blockchain IQ resource.
 * Exactly one authorization: the fetch wrapper above creates a single
 * payment payload and presents it once, with no auto-retry. If the call
 * fails, the error propagates — check the wallet balance / explorer
 * before any manual retry, because the payment may already have
 * settled on-chain.
 */
export async function paidGet(
  resourceId: keyof typeof BIQ_RESOURCES,
  fetchWithPayment: BiqFetch,
): Promise<PaidCallResult> {
  const resource = BIQ_RESOURCES[resourceId];
  const url = `${BIQ_BASE_URL}${resource.path}`;
  const res = await fetchWithPayment(url, { method: "GET" });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `paid call to ${resourceId} failed: HTTP ${res.status} ${body.slice(0, 300)}`,
    );
  }
  const data: unknown = await res.json();
  const header = res.headers.get("PAYMENT-RESPONSE");
  let paymentResponse: unknown = null;
  let txSignature: string | null = null;
  if (header) {
    try {
      paymentResponse = decodePaymentResponseHeader(header);
      txSignature = findTxSignature(paymentResponse);
      if (process.env.BIQ_DEBUG === "1") {
        // eslint-disable-next-line no-console
        console.error("payment receipt:", JSON.stringify(paymentResponse));
      }
    } catch {
      // A missing/unparsable receipt header never invalidates the data.
    }
  }
  return {
    data,
    resource,
    amountAtomic: resource.maxAmountAtomic,
    txSignature,
    paymentResponse,
  };
}

/** Free, no-payment call — used to test parsing before spending anything. */
export async function fetchFree(url: string): Promise<unknown> {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) {
    throw new Error(`free call failed: HTTP ${res.status} for ${url}`);
  }
  return (await res.json()) as unknown;
}
