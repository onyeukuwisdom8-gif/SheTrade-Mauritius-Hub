/**
 * MAMBA ROBOT v2 — real price feeds.
 *
 * THE ONLY place that talks to outside price sources. Every price Mamba
 * uses comes from here, and every price is a real published price:
 *
 *   - "ecb-daily"     — ECB euro foreign-exchange reference rates, via the
 *                        Frankfurter API (https://api.frankfurter.dev), which
 *                        republishes the ECB daily reference rates as JSON.
 *                        Free, no key. Rates are published once a day on
 *                        business days, so a forex price is the latest
 *                        published daily rate — real, but daily, not ticking.
 *                        All 10 forex pairs are computed as cross-rates
 *                        from the EUR base.
 *   - "polymarket"    — the featured Event and Prediction Contract price:
 *                        the real Yes price of the highest-liquidity open
 *                        market on Polymarket's public Gamma API. Free,
 *                        no key. The featured market is reselected once a
 *                        day (UTC) and its price refreshes every 5 minutes.
 *   - "twelvedata"    — live quotes for commodities, indices, treasury
 *                        funds, ETFs, REITs and carbon (via the KRBN ETF).
 *                        Requires TWELVEDATA_API_KEY. DISABLED when the key
 *                        is absent — those assets stay unpriced, never
 *                        invented. Free Basic tier is 800 credits/day and
 *                        8 requests/min, and its licence forbids production
 *                        display / commercial use, so it must NOT be used
 *                        to settle real-money trades on the free tier. The
 *                        paid Grow plan (~$29/mo) is the honest route for
 *                        these assets. Prices are cached ~5 minutes and
 *                        symbols are fetched in one batched request, so a
 *                        page view costs at most one request.
 *
 * HONESTY — READ BEFORE CHANGING THIS FILE:
 * A feed error, timeout, missing symbol or missing key returns null.
 * Nothing here ever falls back to the platform's simulated market stream
 * (market-stream.ts: hardcoded BASE_PRICES + Math.random() candles) and
 * nothing ever invents a price, a score or a result. Callers treat null
 * as "no live price": the asset is not traded, and a trade that cannot
 * be priced at settlement is HELD, never settled on an invented price.
 *
 * Caching: in-memory only, per process. Frankfurter rates refresh at most
 * once an hour; Polymarket selection once a UTC day, price every 5 min;
 * TwelveData prices ~5 min, ranges ~1 hour. In-flight requests are shared
 * so concurrent callers never duplicate a fetch.
 */
const FETCH_TIMEOUT_MS = 10_000;
const ECB_RATES_TTL_MS = 60 * 60 * 1000; // 1 hour (rates change once a day)
const POLYMARKET_PRICE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const TWELVEDATA_PRICE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const TWELVEDATA_RANGE_TTL_MS = 60 * 60 * 1000; // 1 hour
const TWELVEDATA_MIN_INTERVAL_MS = 8_000; // 8 requests/min on the free tier
const TWELVEDATA_BATCH_WINDOW_MS = 50; // collect concurrent symbols, one request

export type MambaFeedName = "ecb-daily" | "polymarket" | "twelvedata";

export interface FeedPrice {
  price: number | null;
  source: MambaFeedName;
  /** ISO timestamp of the underlying published data, when known. */
  asOf: string | null;
  note?: string;
}

export interface FeedRange {
  high: number;
  low: number;
  asOf: string | null;
}

/** Fetch JSON, or null on timeout / non-2xx / bad JSON / wrong shape. */
async function fetchJson(url: string, timeoutMs: number = FETCH_TIMEOUT_MS): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const asFiniteNumber = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

const utcToday = (): string => new Date().toISOString().slice(0, 10);

/* ------------------------------------------------------------------ */
/* ECB daily reference rates via Frankfurter (free, no key)             */
/* ------------------------------------------------------------------ */

const FRANKFURTER_BASE = "https://api.frankfurter.dev/v1";

interface EcbRatesCache {
  date: string;
  rates: Record<string, number>;
  fetchedAt: number;
}

let ecbRatesCache: EcbRatesCache | null = null;
let ecbRatesInflight: Promise<EcbRatesCache | null> | null = null;

async function fetchEcbRates(): Promise<EcbRatesCache | null> {
  const now = Date.now();
  if (ecbRatesCache && now - ecbRatesCache.fetchedAt < ECB_RATES_TTL_MS) return ecbRatesCache;
  if (ecbRatesInflight) return ecbRatesInflight;
  ecbRatesInflight = (async () => {
    try {
      const data = await fetchJson(`${FRANKFURTER_BASE}/latest?base=EUR`);
      if (!isRecord(data) || typeof data.date !== "string" || !isRecord(data.rates)) return null;
      const rates: Record<string, number> = {};
      for (const [code, value] of Object.entries(data.rates)) {
        const n = asFiniteNumber(value);
        if (n !== null) rates[code] = n;
      }
      if (Object.keys(rates).length === 0 || !rates.USD) return null;
      ecbRatesCache = { date: data.date, rates, fetchedAt: Date.now() };
      return ecbRatesCache;
    } finally {
      ecbRatesInflight = null;
    }
  })();
  return ecbRatesInflight;
}

/**
 * Cross-rate for a pair like "EUR/USD" from EUR-based ECB rates.
 * rates[C] = units of C per 1 EUR, so XXX/YYY = rates[YYY] / rates[XXX]
 * (EUR itself is 1). Verified: EUR/USD = USD rate; GBP/USD = USD/GBP;
 * USD/JPY = JPY/USD.
 */
export function ecbCrossRate(rates: Record<string, number>, pair: string): number | null {
  const parts = pair.split("/");
  if (parts.length !== 2) return null;
  const base = parts[0] as string;
  const quote = parts[1] as string;
  const basePerEur = base === "EUR" ? 1 : rates[base];
  const quotePerEur = quote === "EUR" ? 1 : rates[quote];
  if (typeof basePerEur !== "number" || typeof quotePerEur !== "number") return null;
  if (!(basePerEur > 0) || !(quotePerEur > 0)) return null;
  const rate = quotePerEur / basePerEur;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** Latest published ECB daily rate for a forex pair, or null. */
export async function getEcbPrice(pair: string): Promise<FeedPrice> {
  const cache = await fetchEcbRates();
  if (!cache) {
    return { price: null, source: "ecb-daily", asOf: null, note: "ECB reference rates are unavailable right now." };
  }
  const price = ecbCrossRate(cache.rates, pair);
  return {
    price,
    source: "ecb-daily",
    asOf: cache.date,
    ...(price === null ? { note: "No ECB reference rate is published for this pair." } : {}),
  };
}

interface EcbSeriesCache {
  from: string;
  to: string;
  /** date -> currency -> rate (per EUR) */
  days: Record<string, Record<string, number>>;
  fetchedAt: number;
}

let ecbSeriesCache: EcbSeriesCache | null = null;
let ecbSeriesInflight: Promise<EcbSeriesCache | null> | null = null;

async function fetchEcbSeries(days: number): Promise<EcbSeriesCache | null> {
  const now = Date.now();
  if (ecbSeriesCache && now - ecbSeriesCache.fetchedAt < ECB_RATES_TTL_MS) return ecbSeriesCache;
  if (ecbSeriesInflight) return ecbSeriesInflight;
  ecbSeriesInflight = (async () => {
    try {
      const end = new Date();
      const start = new Date(end.getTime() - (days - 1) * 86400 * 1000);
      const fmt = (d: Date): string => d.toISOString().slice(0, 10);
      const data = await fetchJson(`${FRANKFURTER_BASE}/${fmt(start)}..${fmt(end)}?base=EUR`);
      if (!isRecord(data) || !isRecord(data.rates)) return null;
      const parsed: Record<string, Record<string, number>> = {};
      for (const [date, dayRates] of Object.entries(data.rates)) {
        if (!isRecord(dayRates)) continue;
        const rates: Record<string, number> = {};
        for (const [code, value] of Object.entries(dayRates)) {
          const n = asFiniteNumber(value);
          if (n !== null) rates[code] = n;
        }
        if (Object.keys(rates).length > 0) parsed[date] = rates;
      }
      if (Object.keys(parsed).length === 0) return null;
      ecbSeriesCache = {
        from: typeof data.start_date === "string" ? data.start_date : fmt(start),
        to: typeof data.end_date === "string" ? data.end_date : fmt(end),
        days: parsed,
        fetchedAt: Date.now(),
      };
      return ecbSeriesCache;
    } finally {
      ecbSeriesInflight = null;
    }
  })();
  return ecbSeriesInflight;
}

/** Recent range of a forex pair from real ECB daily rates (~14 days). */
export async function getEcbRange(pair: string, days: number = 14): Promise<FeedRange | null> {
  const series = await fetchEcbSeries(days);
  if (!series) return null;
  let high = -Infinity;
  let low = Infinity;
  let latestDate: string | null = null;
  for (const date of Object.keys(series.days).sort()) {
    const dayRates = series.days[date];
    if (!dayRates) continue;
    const rate = ecbCrossRate(dayRates, pair);
    if (rate === null) continue;
    if (rate > high) high = rate;
    if (rate < low) low = rate;
    latestDate = date;
  }
  if (!Number.isFinite(high) || !Number.isFinite(low) || high <= low) return null;
  return { high, low, asOf: latestDate };
}

/* ------------------------------------------------------------------ */
/* Polymarket — featured Event and Prediction Contract (free, no key)   */
/* ------------------------------------------------------------------ */

const POLYMARKET_BASE = "https://gamma-api.polymarket.com";

interface FeaturedEvent {
  /** UTC date this selection was made for. */
  date: string;
  marketId: string;
  question: string;
  price: number | null;
  priceFetchedAt: number;
  asOf: string | null;
}

let featuredEvent: FeaturedEvent | null = null;
let featuredEventInflight: Promise<FeaturedEvent | null> | null = null;

function parseOutcomes(market: Record<string, unknown>): string[] | null {
  try {
    const parsed: unknown = JSON.parse(String(market.outcomes ?? ""));
    if (!Array.isArray(parsed)) return null;
    return parsed.map((o) => String(o));
  } catch {
    return null;
  }
}

function parseOutcomePrices(market: Record<string, unknown>): number[] | null {
  try {
    const parsed: unknown = JSON.parse(String(market.outcomePrices ?? ""));
    if (!Array.isArray(parsed)) return null;
    const prices = parsed.map((p) => Number(p));
    if (prices.some((p) => !Number.isFinite(p))) return null;
    return prices;
  } catch {
    return null;
  }
}

/** Pick the day's featured market: highest-liquidity open binary market. */
async function selectFeaturedEvent(date: string): Promise<FeaturedEvent | null> {
  const data = await fetchJson(
    `${POLYMARKET_BASE}/markets?limit=25&active=true&closed=false&order=liquidity&ascending=false`,
  );
  if (!Array.isArray(data)) return null;
  for (const entry of data) {
    if (!isRecord(entry)) continue;
    const outcomes = parseOutcomes(entry);
    const prices = parseOutcomePrices(entry);
    if (!outcomes || !prices || outcomes.length !== prices.length) continue;
    const yesIndex = outcomes.findIndex((o) => o.toLowerCase() === "yes");
    if (yesIndex < 0) continue;
    const price = prices[yesIndex];
    if (typeof price !== "number" || price < 0 || price > 1) continue;
    const marketId = String(entry.id ?? "");
    if (!marketId) continue;
    return {
      date,
      marketId,
      question: typeof entry.question === "string" ? entry.question : "Event and Prediction Contract",
      price,
      priceFetchedAt: Date.now(),
      asOf: new Date().toISOString(),
    };
  }
  return null;
}

async function fetchFeaturedEventPrice(marketId: string): Promise<number | null> {
  const data = await fetchJson(`${POLYMARKET_BASE}/markets/${encodeURIComponent(marketId)}`);
  if (!isRecord(data)) return null;
  if (data.active !== true || data.closed === true) return null;
  const outcomes = parseOutcomes(data);
  const prices = parseOutcomePrices(data);
  if (!outcomes || !prices || outcomes.length !== prices.length) return null;
  const yesIndex = outcomes.findIndex((o) => o.toLowerCase() === "yes");
  if (yesIndex < 0) return null;
  const price = prices[yesIndex];
  if (typeof price !== "number" || price < 0 || price > 1) return null;
  return price;
}

/** The featured event contract's real Yes price, or null. */
export async function getEventContractPrice(): Promise<FeedPrice> {
  const today = utcToday();
  const now = Date.now();
  if (featuredEvent && featuredEvent.date === today && now - featuredEvent.priceFetchedAt < POLYMARKET_PRICE_TTL_MS) {
    return { price: featuredEvent.price, source: "polymarket", asOf: featuredEvent.asOf };
  }
  if (featuredEventInflight) return featuredEventInflight.then((f) =>
    f ? { price: f.price, source: "polymarket" as const, asOf: f.asOf } : { price: null, source: "polymarket" as const, asOf: null, note: "No event market is available right now." },
  );
  featuredEventInflight = (async () => {
    try {
      // Re-select once a day; refresh the price of the selected market.
      if (!featuredEvent || featuredEvent.date !== today) {
        featuredEvent = await selectFeaturedEvent(today);
        return featuredEvent;
      }
      const price = await fetchFeaturedEventPrice(featuredEvent.marketId);
      if (price === null) {
        // Market closed or unpriced: drop the selection so the next call re-selects.
        featuredEvent = await selectFeaturedEvent(today);
        return featuredEvent;
      }
      featuredEvent = { ...featuredEvent, price, priceFetchedAt: Date.now(), asOf: new Date().toISOString() };
      return featuredEvent;
    } finally {
      featuredEventInflight = null;
    }
  })();
  const result = await featuredEventInflight;
  if (!result) {
    return { price: null, source: "polymarket", asOf: null, note: "No event market is available right now." };
  }
  return { price: result.price, source: "polymarket", asOf: result.asOf };
}

/** The featured market's question, for the UI card (null when none selected). */
export function getFeaturedEventQuestion(): string | null {
  return featuredEvent && featuredEvent.date === utcToday() ? featuredEvent.question : null;
}

/* ------------------------------------------------------------------ */
/* TwelveData — live quotes for everything else (key required)          */
/* ------------------------------------------------------------------ */

export function isTwelveDataEnabled(): boolean {
  return Boolean(process.env.TWELVEDATA_API_KEY?.trim());
}

const TWELVEDATA_BASE = "https://api.twelvedata.com";

interface TdCacheEntry<T> {
  value: T;
  fetchedAt: number;
}

const tdPriceCache = new Map<string, TdCacheEntry<number>>();
const tdRangeCache = new Map<string, TdCacheEntry<FeedRange>>();
let tdLastRequestAt = 0;

async function tdThrottle(): Promise<void> {
  const wait = TWELVEDATA_MIN_INTERVAL_MS - (Date.now() - tdLastRequestAt);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  tdLastRequestAt = Date.now();
}

function tdApiKey(): string | null {
  const key = process.env.TWELVEDATA_API_KEY?.trim();
  return key ? key : null;
}

/**
 * Batched price fetch with a short collect window: concurrent callers for
 * different symbols in the same tick share one HTTP request (one credit
 * per symbol, one request against the 8/min limit). Cached ~5 minutes.
 */
type TdWaiter = { resolve: (price: number | null) => void };
const tdPriceWaiters = new Map<string, TdWaiter[]>();
let tdPriceFlushTimer: ReturnType<typeof setTimeout> | null = null;

function tdFlushPrices(): void {
  tdPriceFlushTimer = null;
  const symbols = [...tdPriceWaiters.keys()];
  if (symbols.length === 0) return;
  const waiters = new Map(tdPriceWaiters);
  tdPriceWaiters.clear();
  void (async () => {
    const key = tdApiKey();
    if (!key) {
      for (const list of waiters.values()) list.forEach((w) => w.resolve(null));
      return;
    }
    await tdThrottle();
    const url = `${TWELVEDATA_BASE}/price?symbol=${symbols.map(encodeURIComponent).join(",")}&apikey=${encodeURIComponent(key)}`;
    const data = await fetchJson(url);
    const prices = new Map<string, number>();
    if (isRecord(data)) {
      if (typeof data.price !== "undefined") {
        // Single-symbol shape: {"price": "123.45"}
        const p = asFiniteNumber(data.price);
        if (p !== null && symbols[0]) prices.set(symbols[0], p);
      } else {
        // Multi-symbol shape: {"AAPL": {"price": "..."}, ...}
        for (const [symbol, entry] of Object.entries(data)) {
          if (!isRecord(entry)) continue;
          const p = asFiniteNumber(entry.price);
          if (p !== null) prices.set(symbol, p);
        }
      }
    }
    const now = Date.now();
    for (const [symbol, list] of waiters) {
      const price = prices.get(symbol) ?? null;
      if (price !== null) tdPriceCache.set(symbol, { value: price, fetchedAt: now });
      list.forEach((w) => w.resolve(price));
    }
  })();
}

export async function getTwelveDataPrice(symbol: string): Promise<number | null> {
  if (!isTwelveDataEnabled()) return null;
  const cached = tdPriceCache.get(symbol);
  if (cached && Date.now() - cached.fetchedAt < TWELVEDATA_PRICE_TTL_MS) return cached.value;
  return new Promise<number | null>((resolve) => {
    const list = tdPriceWaiters.get(symbol) ?? [];
    list.push({ resolve });
    tdPriceWaiters.set(symbol, list);
    if (!tdPriceFlushTimer) {
      tdPriceFlushTimer = setTimeout(tdFlushPrices, TWELVEDATA_BATCH_WINDOW_MS);
    }
  });
}

/**
 * Batched daily-range fetch (time_series, 1day, last 15 sessions) with the
 * same collect-window batching. Cached ~1 hour. Returns null when the
 * series is unavailable — callers show no score, never an invented one.
 */
type TdRangeWaiter = { resolve: (range: FeedRange | null) => void };
const tdRangeWaiters = new Map<string, TdRangeWaiter[]>();
let tdRangeFlushTimer: ReturnType<typeof setTimeout> | null = null;

function tdFlushRanges(): void {
  tdRangeFlushTimer = null;
  const symbols = [...tdRangeWaiters.keys()];
  if (symbols.length === 0) return;
  const waiters = new Map(tdRangeWaiters);
  tdRangeWaiters.clear();
  void (async () => {
    const key = tdApiKey();
    if (!key) {
      for (const list of waiters.values()) list.forEach((w) => w.resolve(null));
      return;
    }
    await tdThrottle();
    const url = `${TWELVEDATA_BASE}/time_series?symbol=${symbols.map(encodeURIComponent).join(",")}&interval=1day&outputsize=15&apikey=${encodeURIComponent(key)}`;
    const data = await fetchJson(url);
    const ranges = new Map<string, FeedRange>();
    const parseValues = (entry: unknown): FeedRange | null => {
      if (!isRecord(entry) || !Array.isArray(entry.values)) return null;
      let high = -Infinity;
      let low = Infinity;
      for (const row of entry.values) {
        if (!isRecord(row)) continue;
        const h = asFiniteNumber(row.high);
        const l = asFiniteNumber(row.low);
        if (h !== null && h > high) high = h;
        if (l !== null && l < low) low = l;
      }
      if (!Number.isFinite(high) || !Number.isFinite(low) || high <= low) return null;
      return { high, low, asOf: new Date().toISOString() };
    };
    if (isRecord(data)) {
      if (Array.isArray(data.values)) {
        // Single-symbol shape.
        const range = parseValues(data);
        if (range && symbols[0]) ranges.set(symbols[0], range);
      } else {
        // Multi-symbol shape: {"AAPL": {meta, values}, ...}
        for (const [symbol, entry] of Object.entries(data)) {
          const range = parseValues(entry);
          if (range) ranges.set(symbol, range);
        }
      }
    }
    const now = Date.now();
    for (const [symbol, list] of waiters) {
      const range = ranges.get(symbol) ?? null;
      if (range) tdRangeCache.set(symbol, { value: range, fetchedAt: now });
      list.forEach((w) => w.resolve(range));
    }
  })();
}

export async function getTwelveDataRange(symbol: string): Promise<FeedRange | null> {
  if (!isTwelveDataEnabled()) return null;
  const cached = tdRangeCache.get(symbol);
  if (cached && Date.now() - cached.fetchedAt < TWELVEDATA_RANGE_TTL_MS) return cached.value;
  return new Promise<FeedRange | null>((resolve) => {
    const list = tdRangeWaiters.get(symbol) ?? [];
    list.push({ resolve });
    tdRangeWaiters.set(symbol, list);
    if (!tdRangeFlushTimer) {
      tdRangeFlushTimer = setTimeout(tdFlushRanges, TWELVEDATA_BATCH_WINDOW_MS);
    }
  });
}

/** Warm the no-key caches once at startup (fire-and-forget, never throws). */
export function warmMambaFeeds(): void {
  void fetchEcbRates().catch(() => undefined);
  void getEventContractPrice().catch(() => undefined);
}
