/**
 * Constants for the Blockchain IQ x402 API (Solana rail).
 *
 * Values below were verified live against the catalog
 * (GET https://www.blockchainiq.co/api/x402/v1) and a real HTTP 402
 * Payment-Required header on 2026-12-07. If Blockchain IQ ever changes
 * its payTo / asset / amounts, update these constants AND the guard tests —
 * the guard refuses to sign anything that does not match them exactly.
 */

export const BIQ_BASE_URL = "https://www.blockchainiq.co";
export const BIQ_API_BASE = `${BIQ_BASE_URL}/api/x402/v1`;

/** Solana mainnet, CAIP-2 form used by x402 v2. */
export const SOLANA_NETWORK = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

/** USDC mint on Solana (6 decimals). */
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Blockchain IQ's Solana recipient for every paid resource. */
export const BIQ_PAY_TO = "HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu";

/** Fee payer advertised in the 402 extra field for Solana routes.
 *  Verified live 2026-12-07 (3 consecutive 402s, stable). Note: the value
 *  originally noted in the contest brief differed by a few characters —
 *  the live server value below is authoritative. */
export const BIQ_FEE_PAYER = "BENrLoUbndxoNMUS5JXApGMtNykLjFXXixMtpDwDR9SP";

/** x402 scheme this kit ever pays with. */
export const EXPECTED_SCHEME = "exact";

/** Max validity window (seconds) this kit accepts on a quote. */
export const MAX_TIMEOUT_SECONDS = 300;

/** USDC has 6 decimals: 1_000_000 atomic units = $1.00. */
export const USDC_DECIMALS = 6;

export interface BiqResource {
  id: string;
  path: string;
  /** Price in USD. */
  priceUsd: number;
  /** Max atomic USDC units the guard will ever authorize for this resource. */
  maxAmountAtomic: string;
  description: string;
}

/**
 * Paid resources exposed by this kit. Prices are the catalog prices
 * (2026-12-07). The guard caps each resource at exactly its catalog price —
 * a server quote above it is refused, never rounded up or retried.
 */
export const BIQ_RESOURCES: Record<string, BiqResource> = {
  brief: {
    id: "brief",
    path: "/api/x402/v1/brief",
    priceUsd: 0.01,
    maxAmountAtomic: "10000",
    description:
      "Market brief: BTC/ETH/SOL/XRP price + 24h/7d/30d moves + rank, macro & crypto events in the next 48h, short risk flags.",
  },
  "event-risk": {
    id: "event-risk",
    path: "/api/x402/v1/event-risk",
    priceUsd: 0.05,
    maxAmountAtomic: "50000",
    description: "Event risk: scheduled events scored for market impact.",
  },
  stablecoins: {
    id: "stablecoins",
    path: "/api/x402/v1/stablecoins",
    priceUsd: 0.02,
    maxAmountAtomic: "20000",
    description: "Circle USDC and EURC snapshot.",
  },
};

export const BIQ_RESOURCE_URLS = new Set(
  Object.values(BIQ_RESOURCES).map((r) => `${BIQ_BASE_URL}${r.path}`),
);

export function resourceForUrl(url: string): BiqResource | undefined {
  return Object.values(BIQ_RESOURCES).find(
    (r) => `${BIQ_BASE_URL}${r.path}` === url,
  );
}

/** Free (no-payment) resources used for parsing tests. */
export const BIQ_SAMPLE_URL = `${BIQ_API_BASE}/sample`;
export const BIQ_CATALOG_URL = BIQ_API_BASE;
