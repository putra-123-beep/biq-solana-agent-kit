/**
 * Response shapes for Blockchain IQ resources used by this kit.
 * Fields are optional-tolerant: the parsers below validate the minimum the
 * kit needs and ignore anything extra, so a new field from the server never
 * breaks a previously working call.
 */

export interface BriefCoin {
  coinId: string;
  symbol: string;
  price: number;
  change24h: number | null;
  change7d: number | null;
  change30d: number | null;
  marketCapRank: number | null;
}

export interface BriefEvent {
  date: string;
  time: string;
  title: string;
  category: string;
  importance: number | null;
}

export interface MarketBrief {
  asOf: string;
  coins: BriefCoin[];
  events: BriefEvent[];
  flags: string[];
  flagCount: number;
  eventCount: number;
}

export interface SampleData {
  chain: string;
  title: string;
  asOf: string;
  transactions: number | null;
  activeAddresses: number | null;
  fees: number | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * Parse a /brief payload. Accepts both the documented envelope
 * `{ data: { asOf, coins, events, flags, ... } }` and a bare data object.
 * Throws on a payload that lacks the coins array — a paid call that returns
 * garbage must fail loudly instead of producing an empty digest.
 */
export function parseMarketBrief(payload: unknown): MarketBrief {
  if (!isRecord(payload)) throw new Error("brief payload is not an object");
  const data = isRecord(payload.data) ? payload.data : payload;
  if (!Array.isArray(data.coins)) {
    throw new Error("brief payload has no coins array");
  }
  const coins: BriefCoin[] = data.coins
    .filter(isRecord)
    .map((c) => ({
      coinId: str(c.coinId),
      symbol: str(c.symbol).toUpperCase(),
      price: num(c.price) ?? 0,
      change24h: num(c.change24h),
      change7d: num(c.change7d),
      change30d: num(c.change30d),
      marketCapRank: num(c.marketCapRank),
    }))
    .filter((c) => c.symbol !== "");
  if (coins.length === 0) throw new Error("brief payload has no usable coins");
  const events: BriefEvent[] = Array.isArray(data.events)
    ? data.events.filter(isRecord).map((e) => ({
        date: str(e.date),
        time: str(e.time),
        title: str(e.title),
        category: str(e.category),
        importance: num(e.importance),
      }))
    : [];
  const flags: string[] = Array.isArray(data.flags)
    ? data.flags.filter((f): f is string => typeof f === "string")
    : [];
  return {
    asOf: str(data.asOf),
    coins,
    events,
    flags,
    flagCount:
      num(data.flagCount) ?? flags.length,
    eventCount: num(data.eventCount) ?? events.length,
  };
}

/** Parse the free /sample payload (used by the no-cost parsing tests). */
export function parseSample(payload: unknown): SampleData {
  if (!isRecord(payload)) throw new Error("sample payload is not an object");
  const data = isRecord(payload.data) ? payload.data : payload;
  if (!isRecord(data)) throw new Error("sample payload has no data object");
  const metric = (key: string): number | null => {
    const m = data[key];
    return isRecord(m) ? num(m.value) : null;
  };
  return {
    chain: str(data.chain),
    title: str(data.title),
    asOf: str(data.asOf),
    transactions: metric("transactions"),
    activeAddresses: metric("activeAddresses"),
    fees: metric("fees"),
  };
}

/** Best-effort parse of /event-risk: keep the raw JSON, surface counts. */
export function summarizeEventRisk(payload: unknown): {
  raw: unknown;
  keys: string[];
} {
  if (!isRecord(payload)) throw new Error("event-risk payload is not an object");
  const data = isRecord(payload.data) ? payload.data : payload;
  return { raw: data, keys: Object.keys(data as Record<string, unknown>) };
}

/** Best-effort parse of /stablecoins: keep the raw JSON, surface counts. */
export function summarizeStablecoins(payload: unknown): {
  raw: unknown;
  keys: string[];
} {
  if (!isRecord(payload)) throw new Error("stablecoins payload is not an object");
  const data = isRecord(payload.data) ? payload.data : payload;
  return { raw: data, keys: Object.keys(data as Record<string, unknown>) };
}
