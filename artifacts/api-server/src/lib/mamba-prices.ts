/**
 * MAMBA ROBOT v2 — price adapter.
 *
 * THE ONLY place that maps v2 assets to prices. Every price comes from a
 * real published feed via lib/mamba-feed.ts:
 *
 *   - "ecb-daily"   — ECB euro reference rates (Frankfurter API, free).
 *                      All 10 forex pairs, as cross-rates from the EUR base.
 *   - "polymarket"  — the featured Event and Prediction Contract: the real
 *                      Yes price of the highest-liquidity open Polymarket
 *                      market, reselected once a day (free, no key).
 *   - "twelvedata"  — live quotes for commodities, indices, treasury
 *                      funds, ETFs, REITs and carbon (KRBN ETF). Requires
 *                      TWELVEDATA_API_KEY; DISABLED when the key is absent.
 *                      Free Basic tier is 800 credits/day and its licence
 *                      forbids production display / commercial use — it
 *                      must NOT settle real-money trades on the free tier;
 *                      the paid Grow plan is the honest route for these.
 *
 * HONESTY — READ BEFORE CHANGING THIS FILE:
 * A feed error, timeout, missing symbol or missing key returns price null.
 * Nothing here ever falls back to the platform's simulated market stream
 * (market-stream.ts: hardcoded BASE_PRICES + Math.random() candles) and
 * nothing ever invents a price, a score or a result. An asset with no
 * real price is never traded — the UI says the price is unavailable.
 * Scores come only from real recent price history (ECB daily rates for
 * forex, TwelveData daily bars otherwise); when no history is available
 * the score is null, never invented. Every trade records its price_source.
 */
import {
  getEcbPrice,
  getEcbRange,
  getEventContractPrice,
  getTwelveDataPrice,
  getTwelveDataRange,
  isTwelveDataEnabled,
  warmMambaFeeds,
  type FeedPrice,
  type MambaFeedName,
} from "./mamba-feed";

// Warm the no-key feeds once at import so first requests hit a warm cache.
warmMambaFeeds();

export type { MambaFeedName };

export type MambaAssetCategory =
  | "Forex"
  | "Commodities"
  | "Global stock indices"
  | "Fixed Income"
  | "Derivatives, Funds and Alternatives";

export interface MambaAsset {
  /** Display symbol, e.g. "EUR/USD". */
  symbol: string;
  name: string;
  category: MambaAssetCategory;
  /**
   * Real feed that prices this asset, or null when no feed exists.
   * Only assets with a feed can be priced or traded.
   */
  feed: MambaFeedName | null;
  /**
   * Symbol on that feed (forex pair for ECB, TwelveData symbol otherwise),
   * or null when no feed exists. The event contract has no fixed symbol —
   * its market is selected daily by the feed.
   */
  feedSymbol: string | null;
  /** Why there is no feed, for the UI note. */
  noFeedReason?: string;
}

/**
 * The exact category/asset lists from the user's v2 prompt, each mapped to
 * its real feed. Fixed income is priced through the treasury funds that
 * track it (BIL = 1–3 month T-Bills, IEF = 7–10 year notes, TLT = 20+ year
 * bonds); carbon credits through the KRBN carbon ETF.
 */
export const MAMBA_ASSET_UNIVERSE: MambaAsset[] = [
  // Forex — ECB reference rates (Frankfurter, free, no key).
  { symbol: "EUR/USD", name: "Euro / US Dollar", category: "Forex", feed: "ecb-daily", feedSymbol: "EUR/USD" },
  { symbol: "GBP/USD", name: "British Pound / US Dollar", category: "Forex", feed: "ecb-daily", feedSymbol: "GBP/USD" },
  { symbol: "USD/JPY", name: "US Dollar / Japanese Yen", category: "Forex", feed: "ecb-daily", feedSymbol: "USD/JPY" },
  { symbol: "USD/CHF", name: "US Dollar / Swiss Franc", category: "Forex", feed: "ecb-daily", feedSymbol: "USD/CHF" },
  { symbol: "AUD/USD", name: "Australian Dollar / US Dollar", category: "Forex", feed: "ecb-daily", feedSymbol: "AUD/USD" },
  { symbol: "USD/CAD", name: "US Dollar / Canadian Dollar", category: "Forex", feed: "ecb-daily", feedSymbol: "USD/CAD" },
  { symbol: "NZD/USD", name: "New Zealand Dollar / US Dollar", category: "Forex", feed: "ecb-daily", feedSymbol: "NZD/USD" },
  { symbol: "EUR/GBP", name: "Euro / British Pound", category: "Forex", feed: "ecb-daily", feedSymbol: "EUR/GBP" },
  { symbol: "EUR/CHF", name: "Euro / Swiss Franc", category: "Forex", feed: "ecb-daily", feedSymbol: "EUR/CHF" },
  { symbol: "GBP/JPY", name: "British Pound / Japanese Yen", category: "Forex", feed: "ecb-daily", feedSymbol: "GBP/JPY" },
  // Commodities — TwelveData live quotes (key required).
  { symbol: "Gold", name: "Gold", category: "Commodities", feed: "twelvedata", feedSymbol: "XAU/USD" },
  { symbol: "Silver", name: "Silver", category: "Commodities", feed: "twelvedata", feedSymbol: "XAG/USD" },
  { symbol: "Platinum", name: "Platinum", category: "Commodities", feed: "twelvedata", feedSymbol: "XPT/USD" },
  { symbol: "Brent Crude Oil", name: "Brent Crude Oil", category: "Commodities", feed: "twelvedata", feedSymbol: "BRENT/USD" },
  { symbol: "WTI Crude Oil", name: "WTI Crude Oil", category: "Commodities", feed: "twelvedata", feedSymbol: "WTI/USD" },
  { symbol: "Natural Gas", name: "Natural Gas", category: "Commodities", feed: "twelvedata", feedSymbol: "NG/USD" },
  // Global stock indices — TwelveData live quotes (key required).
  { symbol: "Nasdaq 100", name: "Nasdaq 100", category: "Global stock indices", feed: "twelvedata", feedSymbol: "NDX" },
  { symbol: "S&P 500", name: "S&P 500", category: "Global stock indices", feed: "twelvedata", feedSymbol: "SPX" },
  { symbol: "Dow 30", name: "Dow Jones Industrial Average (Dow 30)", category: "Global stock indices", feed: "twelvedata", feedSymbol: "DJI" },
  { symbol: "Nikkei 225", name: "Nikkei 225", category: "Global stock indices", feed: "twelvedata", feedSymbol: "N225" },
  // Fixed income — priced through the treasury funds that track them.
  { symbol: "US Treasury Bills", name: "US Treasury Bills", category: "Fixed Income", feed: "twelvedata", feedSymbol: "BIL" },
  { symbol: "10-Year US Treasury Notes", name: "10-Year US Treasury Notes", category: "Fixed Income", feed: "twelvedata", feedSymbol: "IEF" },
  { symbol: "20-Year US Treasury Bonds", name: "20-Year US Treasury Bonds", category: "Fixed Income", feed: "twelvedata", feedSymbol: "TLT" },
  // Derivatives, funds and alternatives — TwelveData live quotes (key required),
  // except the event contract, which is priced by Polymarket (free, no key).
  { symbol: "S&P 500 ETF", name: "S&P 500 ETF", category: "Derivatives, Funds and Alternatives", feed: "twelvedata", feedSymbol: "SPY" },
  { symbol: "Nasdaq 100 ETF", name: "Nasdaq 100 ETF", category: "Derivatives, Funds and Alternatives", feed: "twelvedata", feedSymbol: "QQQ" },
  { symbol: "Gold ETF", name: "Gold ETF", category: "Derivatives, Funds and Alternatives", feed: "twelvedata", feedSymbol: "GLD" },
  { symbol: "Energy Sector ETF", name: "Energy Sector ETF", category: "Derivatives, Funds and Alternatives", feed: "twelvedata", feedSymbol: "XLE" },
  { symbol: "Leveraged Nasdaq ETF", name: "Leveraged Nasdaq ETF", category: "Derivatives, Funds and Alternatives", feed: "twelvedata", feedSymbol: "QLD" },
  { symbol: "REITs", name: "Real Estate Investment Trusts (REITs)", category: "Derivatives, Funds and Alternatives", feed: "twelvedata", feedSymbol: "VNQ" },
  { symbol: "Carbon Credits", name: "Carbon Credits and Emissions Permits", category: "Derivatives, Funds and Alternatives", feed: "twelvedata", feedSymbol: "KRBN" },
  { symbol: "Event and Prediction Contract", name: "Featured Event and Prediction Contract", category: "Derivatives, Funds and Alternatives", feed: "polymarket", feedSymbol: null },
];

export const MAMBA_CATEGORIES: MambaAssetCategory[] = [
  "Forex",
  "Commodities",
  "Global stock indices",
  "Fixed Income",
  "Derivatives, Funds and Alternatives",
];

/**
 * Assets that can actually be priced (and therefore traded) right now.
 * TwelveData assets count only when TWELVEDATA_API_KEY is set.
 */
export function getPricedAssets(): MambaAsset[] {
  const twelveDataOn = isTwelveDataEnabled();
  return MAMBA_ASSET_UNIVERSE.filter((a) => {
    if (a.feed === null) return false;
    // The event contract has no fixed symbol (its market is picked daily).
    if (a.feed !== "polymarket" && a.feedSymbol === null) return false;
    if (a.feed === "twelvedata" && !twelveDataOn) return false;
    return true;
  });
}

export function findMambaAsset(symbol: string): MambaAsset | undefined {
  return MAMBA_ASSET_UNIVERSE.find((a) => a.symbol === symbol);
}

/** Match a normalised symbol ("EURUSD", "GOLD") back to a universe asset. */
export function findMambaAssetByNormalized(normalized: string): MambaAsset | undefined {
  const norm = (s: string): string => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return MAMBA_ASSET_UNIVERSE.find((a) => norm(a.symbol) === normalized);
}

export interface MambaPrice {
  symbol: string;
  price: number | null;
  priceAvailable: boolean;
  source: string;
  asOf: string | null;
  note?: string;
}

function toMambaPrice(symbol: string, feedPrice: FeedPrice, noFeedReason?: string): MambaPrice {
  return {
    symbol,
    price: feedPrice.price,
    priceAvailable: feedPrice.price !== null,
    source: feedPrice.source,
    asOf: feedPrice.asOf,
    ...(feedPrice.price === null
      ? { note: feedPrice.note ?? noFeedReason ?? "No live price is available for this asset." }
      : {}),
  };
}

/**
 * The live price for a v2 asset from its real feed, or null when no feed
 * exists, the key is missing, or the feed is down. Never falls back to
 * the simulated platform stream.
 */
export async function getMambaAssetPrice(assetSymbol: string): Promise<MambaPrice> {
  const asset = findMambaAsset(assetSymbol);
  if (!asset) {
    return { symbol: assetSymbol, price: null, priceAvailable: false, source: "none", asOf: null, note: "Unknown asset." };
  }
  if (asset.feed === null) {
    return { symbol: assetSymbol, price: null, priceAvailable: false, source: "none", asOf: null, note: asset.noFeedReason ?? "No live price is available for this asset." };
  }
  if (asset.feed === "ecb-daily") {
    return toMambaPrice(asset.symbol, await getEcbPrice(asset.feedSymbol ?? asset.symbol), asset.noFeedReason);
  }
  if (asset.feed === "polymarket") {
    return toMambaPrice(asset.symbol, await getEventContractPrice(), asset.noFeedReason);
  }
  // twelvedata
  if (!isTwelveDataEnabled()) {
    return {
      symbol: assetSymbol,
      price: null,
      priceAvailable: false,
      source: "twelvedata",
      asOf: null,
      note: "Live quotes for this asset need a market-data key, which is not connected yet.",
    };
  }
  const price = await getTwelveDataPrice(asset.feedSymbol ?? asset.symbol);
  return {
    symbol: assetSymbol,
    price,
    priceAvailable: price !== null,
    source: "twelvedata",
    asOf: price !== null ? new Date().toISOString() : null,
    ...(price === null ? { note: "No live quote is available for this asset right now." } : {}),
  };
}

/** Score = the price's position in its recent range, 0–100, or null. */
export function computeScore(price: number, high: number, low: number): number | null {
  if (!Number.isFinite(price) || !Number.isFinite(high) || !Number.isFinite(low)) return null;
  if (high <= low) return null;
  const score = ((price - low) / (high - low)) * 100;
  if (!Number.isFinite(score)) return null;
  return Math.round(Math.min(100, Math.max(0, score)) * 100) / 100;
}

export function scoreLabel(score: number | null): string | null {
  if (score === null) return null;
  if (score >= 60) return "Favourable";
  if (score >= 40) return "Watch closely";
  return "Not favourable";
}

/**
 * Score + label for an asset from real recent price history only:
 * ECB daily rates (~14 days) for forex, TwelveData daily bars for the
 * rest. Polymarket has no history feed here, so its score is null.
 * Nulls mean "no score" — never an invented one.
 */
export async function getMambaAssetScore(assetSymbol: string): Promise<{ score: number | null; label: string | null }> {
  const asset = findMambaAsset(assetSymbol);
  if (!asset || asset.feed === null) return { score: null, label: null };
  const quote = await getMambaAssetPrice(assetSymbol);
  if (!quote.priceAvailable || quote.price === null) return { score: null, label: null };
  if (asset.feed === "ecb-daily") {
    const range = await getEcbRange(asset.feedSymbol ?? asset.symbol);
    if (!range) return { score: null, label: null };
    const score = computeScore(quote.price, range.high, range.low);
    return { score, label: scoreLabel(score) };
  }
  if (asset.feed === "twelvedata") {
    if (!isTwelveDataEnabled()) return { score: null, label: null };
    const range = await getTwelveDataRange(asset.feedSymbol ?? asset.symbol);
    if (!range) return { score: null, label: null };
    const score = computeScore(quote.price, range.high, range.low);
    return { score, label: scoreLabel(score) };
  }
  // polymarket: no real price history available here.
  return { score: null, label: null };
}

/**
 * Deterministic daily pick, seeded by user + UTC date so every caller agrees
 * on the day's set: one asset from each category first, then round-robin
 * from the categories again until the allowance is filled, with the
 * categories and the assets inside them reshuffled every day.
 *
 * Only real-feed-priced assets are eligible. When fewer eligible assets exist
 * than the allowance, later rounds reuse assets (each repeat is a separate
 * trade with its own reference). Never returns an unpriced asset.
 */
export function selectDailyAssets(userId: string, date: string, allowance: number): MambaAsset[] {
  if (allowance <= 0) return [];
  const pricedAssets = getPricedAssets();
  const seed = hashSeed(`${userId}:${date}`);
  const rand = mulberry32(seed);
  const shuffledCategories = shuffle([...MAMBA_CATEGORIES], rand);
  const assetsByCategory = new Map<MambaAssetCategory, MambaAsset[]>();
  for (const category of MAMBA_CATEGORIES) {
    assetsByCategory.set(
      category,
      shuffle(pricedAssets.filter((a) => a.category === category), rand),
    );
  }
  const picked: MambaAsset[] = [];
  // Round-robin: one from each category per round until the allowance fills.
  let round = 0;
  while (picked.length < allowance) {
    let addedThisRound = false;
    for (const category of shuffledCategories) {
      if (picked.length >= allowance) break;
      const assets = assetsByCategory.get(category) ?? [];
      if (assets.length === 0) continue;
      picked.push(assets[round % assets.length]);
      addedThisRound = true;
    }
    if (!addedThisRound) break;
    round += 1;
  }
  return picked;
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
