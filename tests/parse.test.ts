/**
 * Parsing + formatting tests.
 * - Free sample: fetched live from Blockchain IQ (no payment).
 * - Brief parsing: uses the example payload published inside the catalog's
 *   own 402 Payment-Required header (public, no payment), plus a realistic
 *   hand-built payload, so parsing is verified without spending.
 * - Formatter: pure, deterministic, checked against exact output.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { parseMarketBrief, parseSample } from "../src/types.js";
import { formatMorningBrief, marketMood } from "../src/format.js";
import { fetchFree } from "../src/client.js";
import { BIQ_SAMPLE_URL } from "../src/constants.js";

/** Example brief payload from the catalog's 402 `bazaar.output.example`. */
const catalogExampleBrief = {
  source: "Blockchain IQ",
  disclaimer: "Market data and analysis, not investment advice.",
  terms: "https://www.blockchainiq.co/terms",
  flagCount: 1,
  eventCount: 1,
  data: {
    asOf: "2026-10-10T07:10:24.000Z",
    coins: [
      {
        coinId: "bitcoin",
        symbol: "btc",
        price: 82655,
        change24h: 0.21,
        change7d: -4.1,
        change30d: -8.7,
        marketCapRank: 1,
        priceSource: "biq",
      },
    ],
    events: [
      {
        date: "2026-10-10",
        time: "08:30",
        title: "Producer Price Index (PPI)",
        category: "Macro",
        importance: 3,
      },
    ],
    flags: [
      "1 high-importance event in the next 48h: Producer Price Index (PPI) (2026-10-10 08:30 ET)",
    ],
  },
};

test("parses the catalog example brief payload", () => {
  const brief = parseMarketBrief(catalogExampleBrief);
  assert.equal(brief.asOf, "2026-10-10T07:10:24.000Z");
  assert.equal(brief.coins.length, 1);
  assert.equal(brief.coins[0].symbol, "BTC");
  assert.equal(brief.coins[0].price, 82655);
  assert.equal(brief.coins[0].change24h, 0.21);
  assert.equal(brief.events.length, 1);
  assert.equal(brief.events[0].title, "Producer Price Index (PPI)");
  assert.equal(brief.flags.length, 1);
});

test("rejects brief payloads without coins", () => {
  assert.throws(() => parseMarketBrief({ data: { coins: [] } }), /no usable coins/);
  assert.throws(() => parseMarketBrief({ data: {} }), /no coins array/);
  assert.throws(() => parseMarketBrief(null), /not an object/);
});

test("formats a morning brief deterministically", () => {
  const brief = parseMarketBrief(catalogExampleBrief);
  const digest = formatMorningBrief(brief);
  assert.match(digest, /# ☀️ Morning Brief — 2026-10-10/);
  assert.match(digest, /\*\*BTC\*\* \(#1\) \$82,655/);
  assert.match(digest, /Producer Price Index \(PPI\)/);
  assert.match(digest, /Risk flags/);
  assert.match(digest, /not investment advice/);
  assert.match(digest, /\$0\.01\/call/);
  assert.equal(marketMood(brief), "Mixed — average 24h move +0.21%.");
});

test("parses the live free sample (no payment)", async () => {
  const payload = await fetchFree(BIQ_SAMPLE_URL);
  const sample = parseSample(payload);
  assert.equal(sample.chain, "btc");
  assert.equal(sample.title, "Bitcoin Network");
  assert.ok(typeof sample.transactions === "number" && sample.transactions > 0);
  assert.ok(typeof sample.activeAddresses === "number" && sample.activeAddresses > 0);
  assert.ok(typeof sample.fees === "number" && sample.fees > 0);
});

test("parses a multi-coin brief and sorts events by importance", () => {
  const brief = parseMarketBrief({
    data: {
      asOf: "2026-12-07T00:00:00.000Z",
      coins: [
        { coinId: "bitcoin", symbol: "btc", price: 90000, change24h: 3.5, change7d: 1, change30d: 2, marketCapRank: 1 },
        { coinId: "solana", symbol: "sol", price: 123.45, change24h: -5.25, change7d: -1, change30d: 4, marketCapRank: 5 },
      ],
      events: [
        { date: "2026-12-08", time: "10:00", title: "Minor thing", category: "Crypto", importance: 1 },
        { date: "2026-12-07", time: "14:00", title: "Big thing", category: "Macro", importance: 3 },
      ],
      flags: [],
    },
  });
  assert.equal(marketMood(brief), "Mixed — average 24h move -0.88%.");
  const digest = formatMorningBrief(brief);
  assert.ok(digest.indexOf("Big thing") < digest.indexOf("Minor thing"));
  assert.match(digest, /SOL.*▼ -5\.25%/);
});
