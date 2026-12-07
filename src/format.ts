/**
 * "Morning brief" formatter — the creative layer of this kit.
 *
 * Turns a raw /brief payload into a short, readable Markdown digest:
 * coin moves (with 24h/7d/30d changes), the events that matter in the next
 * 48h, and the risk flags. Nothing here is investment advice; the digest
 * always carries Blockchain IQ's disclaimer.
 */

import type { BriefCoin, MarketBrief } from "./types.js";

const DISCLAIMER =
  "Market data and analysis, not investment advice. Source: Blockchain IQ.";

function arrow(change: number | null): string {
  if (change === null || change === undefined) return "·";
  if (change > 0) return "▲";
  if (change < 0) return "▼";
  return "·";
}

function pct(change: number | null): string {
  if (change === null || change === undefined) return "n/a";
  const sign = change > 0 ? "+" : "";
  return `${sign}${change.toFixed(2)}%`;
}

function fmtPrice(price: number): string {
  return price >= 1000
    ? `$${price.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
    : `$${price.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
}

function formatCoin(c: BriefCoin): string {
  const rank = c.marketCapRank !== null ? ` (#${c.marketCapRank})` : "";
  return (
    `- **${c.symbol}**${rank} ${fmtPrice(c.price)} ` +
    `${arrow(c.change24h)} ${pct(c.change24h)} (24h) · ` +
    `${arrow(c.change7d)} ${pct(c.change7d)} (7d) · ` +
    `${arrow(c.change30d)} ${pct(c.change30d)} (30d)`
  );
}

/** One-line market mood from the average 24h move of the brief's coins. */
export function marketMood(brief: MarketBrief): string {
  const moves = brief.coins
    .map((c) => c.change24h)
    .filter((v): v is number => v !== null);
  if (moves.length === 0) return "No 24h data in this brief.";
  const avg = moves.reduce((a, b) => a + b, 0) / moves.length;
  if (avg > 2) return `Broadly up — average 24h move +${avg.toFixed(2)}%.`;
  if (avg < -2) return `Broadly down — average 24h move ${avg.toFixed(2)}%.`;
  return `Mixed — average 24h move ${avg >= 0 ? "+" : ""}${avg.toFixed(2)}%.`;
}

export function formatMorningBrief(brief: MarketBrief): string {
  const lines: string[] = [];
  const date = brief.asOf ? brief.asOf.slice(0, 10) : "today";
  lines.push(`# ☀️ Morning Brief — ${date}`);
  lines.push("");
  lines.push(marketMood(brief));
  lines.push("");
  lines.push("## Coins");
  for (const coin of brief.coins) lines.push(formatCoin(coin));
  lines.push("");
  if (brief.events.length > 0) {
    lines.push("## Events in the next 48h");
    const sorted = [...brief.events].sort(
      (a, b) => (b.importance ?? 0) - (a.importance ?? 0),
    );
    for (const e of sorted) {
      const stars =
        e.importance !== null && e.importance > 0
          ? ` ${"★".repeat(Math.min(3, e.importance))}`
          : "";
      const when = [e.date, e.time].filter(Boolean).join(" ");
      const cat = e.category ? ` (${e.category})` : "";
      lines.push(`- ${when ? `**${when}** — ` : ""}${e.title}${cat}${stars}`);
    }
    lines.push("");
  }
  if (brief.flags.length > 0) {
    lines.push("## ⚠️ Risk flags");
    for (const f of brief.flags) lines.push(`- ${f}`);
    lines.push("");
  }
  lines.push(`_${DISCLAIMER}_`);
  lines.push(`_As of ${brief.asOf || "unknown"} · via Blockchain IQ x402 ($0.01/call)._`);
  return lines.join("\n");
}
