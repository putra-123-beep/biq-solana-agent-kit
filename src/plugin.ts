/**
 * Solana Agent Kit plugin: Blockchain IQ market data.
 *
 * Exposes three actions (tools) to a SolanaAgentKit agent. Each action does
 * exactly ONE paid x402 call through the guarded client (client.ts) and
 * returns structured data — the agent never touches a private key and never
 * signs anything the guard has not approved.
 *
 * Usage:
 * ```ts
 * import { SolanaAgentKit } from "solana-agent-kit";
 * import { createBiqPlugin } from "biq-solana-agent-kit";
 *
 * const agent = new SolanaAgentKit({ privateKey, rpcUrl });
 * agent.use(createBiqPlugin());
 * // agent now has getMarketBrief / getEventRisk / getStablecoinSnapshot
 * // as methods, plus matching LangChain / Vercel AI / OpenAI tools.
 * ```
 *
 * The plugin needs a paid-call fetch to work. Build one with
 * `createBiqFetch(await loadSignerFromEnv())` and pass it in; if omitted,
 * the actions throw a clear error telling the operator how to configure it.
 * (The signer is deliberately NOT taken from the SolanaAgentKit wallet:
 * keeping the payment wallet separate from the agent's main wallet limits
 * blast radius, and the agent kit wallet may be sign-only or empty.)
 */

import { z } from "zod";
import type { Action, Plugin, SolanaAgentKit } from "solana-agent-kit";
import { createBiqFetch, loadSignerFromEnv, paidGet, type BiqFetch } from "./client.js";
import { formatMorningBrief } from "./format.js";
import { parseMarketBrief } from "./types.js";
import { BIQ_RESOURCES } from "./constants.js";

export interface BiqPluginOptions {
  /**
   * Pre-built guarded fetch (see createBiqFetch). If omitted, the plugin
   * builds one lazily from SOLANA_KEYPAIR_PATH / BIQ_WALLET on first use.
   */
  fetchWithPayment?: BiqFetch;
}

const emptySchema = z.object({});

function actionError(action: string, err: unknown): Record<string, unknown> {
  return {
    status: "error",
    action,
    message: err instanceof Error ? err.message : String(err),
  };
}

export function createBiqPlugin(options: BiqPluginOptions = {}): Plugin {
  let cachedFetch: BiqFetch | null = options.fetchWithPayment ?? null;

  async function getFetch(): Promise<BiqFetch> {
    if (!cachedFetch) {
      cachedFetch = createBiqFetch(await loadSignerFromEnv());
    }
    return cachedFetch;
  }

  const getMarketBrief: Action = {
    name: "getMarketBrief",
    similes: [
      "get market brief",
      "morning brief",
      "crypto market brief",
      "what is the market doing",
      "market digest",
    ],
    description:
      "Fetch the Blockchain IQ market brief ($0.01, paid in USDC on Solana " +
      "via x402): BTC/ETH/SOL/XRP prices with 24h/7d/30d moves and rank, " +
      "macro & crypto events in the next 48h, and short risk flags. " +
      "Returns the parsed brief plus a ready-to-read Markdown digest.",
    examples: [
      [
        {
          input: {},
          output: {
            status: "success",
            asOf: "2026-12-07T00:00:00.000Z",
            coins: [{ symbol: "BTC", price: 82655, change24h: 0.21 }],
            digest: "# ☀️ Morning Brief — 2026-12-07\n\n...",
          },
          explanation: "Agent asks for the morning market brief.",
        },
      ],
    ],
    schema: emptySchema,
    handler: async (_agent: SolanaAgentKit, _input: Record<string, unknown>) => {
      try {
        const result = await paidGet("brief", await getFetch());
        const brief = parseMarketBrief(result.data);
        return {
          status: "success",
          costUsd: BIQ_RESOURCES.brief.priceUsd,
          txSignature: result.txSignature,
          asOf: brief.asOf,
          coins: brief.coins,
          events: brief.events,
          flags: brief.flags,
          digest: formatMorningBrief(brief),
        };
      } catch (err) {
        return actionError("getMarketBrief", err);
      }
    },
  };

  const getEventRisk: Action = {
    name: "getEventRisk",
    similes: ["get event risk", "event risk", "what events move the market"],
    description:
      "Fetch the Blockchain IQ event-risk report ($0.05, paid in USDC on " +
      "Solana via x402): scheduled events scored for market impact. " +
      "Returns the raw report plus its top-level keys.",
    examples: [
      [
        {
          input: {},
          output: { status: "success", costUsd: 0.05 },
          explanation: "Agent checks which upcoming events carry market risk.",
        },
      ],
    ],
    schema: emptySchema,
    handler: async (_agent: SolanaAgentKit, _input: Record<string, unknown>) => {
      try {
        const result = await paidGet("event-risk", await getFetch());
        return {
          status: "success",
          costUsd: BIQ_RESOURCES["event-risk"].priceUsd,
          txSignature: result.txSignature,
          data: result.data,
        };
      } catch (err) {
        return actionError("getEventRisk", err);
      }
    },
  };

  const getStablecoinSnapshot: Action = {
    name: "getStablecoinSnapshot",
    similes: [
      "get stablecoin snapshot",
      "stablecoin snapshot",
      "USDC EURC snapshot",
    ],
    description:
      "Fetch the Blockchain IQ Circle USDC/EURC snapshot ($0.02, paid in " +
      "USDC on Solana via x402). Returns the raw snapshot.",
    examples: [
      [
        {
          input: {},
          output: { status: "success", costUsd: 0.02 },
          explanation: "Agent checks the USDC/EURC snapshot.",
        },
      ],
    ],
    schema: emptySchema,
    handler: async (_agent: SolanaAgentKit, _input: Record<string, unknown>) => {
      try {
        const result = await paidGet("stablecoins", await getFetch());
        return {
          status: "success",
          costUsd: BIQ_RESOURCES.stablecoins.priceUsd,
          txSignature: result.txSignature,
          data: result.data,
        };
      } catch (err) {
        return actionError("getStablecoinSnapshot", err);
      }
    },
  };

  const actions: Action[] = [getMarketBrief, getEventRisk, getStablecoinSnapshot];

  return {
    name: "biq",
    methods: {
      getMarketBrief: async () => getMarketBrief.handler(null as never, {}),
      getEventRisk: async () => getEventRisk.handler(null as never, {}),
      getStablecoinSnapshot: async () =>
        getStablecoinSnapshot.handler(null as never, {}),
    },
    actions,
    initialize(_agent: SolanaAgentKit): void {
      // No agent-wallet access needed: payments use the injected x402 signer.
    },
  };
}
