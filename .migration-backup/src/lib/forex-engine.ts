/**
 * Real-time forex data engine.
 *
 * Generates realistic, continuously-updating price data for major forex pairs
 * and cryptocurrencies. Uses a geometric brownian motion model to produce
 * believable tick-by-tick price movements, and exposes a subscribe/unsubscribe
 * API that components use for live updates.
 *
 * Also generates OHLCV candlestick data at multiple timeframes with proper
 * candle aggregation, so the chart component can render historical + live
 * candles that update in real time.
 *
 * Instruments can be loaded from the `market_instruments` DB table (admin-controlled)
 * with fallback to the hardcoded list. Admin price overrides pin an instrument's
 * price to a fixed value instead of the random walk.
 */

import { supabase } from '@/lib/supabase';

export interface PriceTick {
  symbol: string;
  bid: number;
  ask: number;
  change: number; // percent change from session open
  high: number;
  low: number;
  timestamp: number;
}

export interface Candle {
  time: number; // epoch ms of candle open
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Timeframe = '1m' | '5m' | '15m' | '1H' | '4H' | '1D';

export const TIMEFRAME_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1H': 3_600_000,
  '4H': 14_400_000,
  '1D': 86_400_000,
};

export type InstrumentCategory = 'Forex' | 'Crypto' | 'Stocks' | 'Commodities' | 'Indices';

export interface Instrument {
  symbol: string;
  name: string;
  category: InstrumentCategory;
  basePrice: number;
  pipSize: number;
  volatility: number; // relative volatility per tick
  isVisible?: boolean;
  adminPrice?: number | null;
  priceOverrideActive?: boolean;
  sortOrder?: number;
}

// DB row shape from get_visible_instruments / admin_get_all_instruments
interface DbInstrument {
  id: string;
  symbol: string;
  name: string;
  category: string;
  base_price: number;
  pip_size: number;
  volatility: number;
  is_visible: boolean;
  admin_price: number | null;
  price_override_active: boolean;
  sort_order: number;
}

export const INSTRUMENTS: Instrument[] = [
  { symbol: 'EUR/USD', name: 'Euro / US Dollar', category: 'Forex', basePrice: 1.0850, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'GBP/USD', name: 'British Pound / US Dollar', category: 'Forex', basePrice: 1.2650, pipSize: 0.0001, volatility: 0.0004 },
  { symbol: 'USD/JPY', name: 'US Dollar / Japanese Yen', category: 'Forex', basePrice: 156.50, pipSize: 0.01, volatility: 0.03 },
  { symbol: 'AUD/USD', name: 'Australian Dollar / US Dollar', category: 'Forex', basePrice: 0.6580, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'USD/CHF', name: 'US Dollar / Swiss Franc', category: 'Forex', basePrice: 0.8820, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'USD/CAD', name: 'US Dollar / Canadian Dollar', category: 'Forex', basePrice: 1.3680, pipSize: 0.0001, volatility: 0.0004 },
  { symbol: 'NZD/USD', name: 'New Zealand Dollar / US Dollar', category: 'Forex', basePrice: 0.6020, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'BTC/USD', name: 'Bitcoin / US Dollar', category: 'Crypto', basePrice: 67432, pipSize: 1, volatility: 25 },
  { symbol: 'ETH/USD', name: 'Ethereum / US Dollar', category: 'Crypto', basePrice: 3521, pipSize: 0.1, volatility: 3 },
  { symbol: 'SOL/USD', name: 'Solana / US Dollar', category: 'Crypto', basePrice: 178.45, pipSize: 0.01, volatility: 0.8 },
  { symbol: 'XRP/USD', name: 'Ripple / US Dollar', category: 'Crypto', basePrice: 0.6230, pipSize: 0.0001, volatility: 0.004 },
  { symbol: 'AAPL', name: 'Apple Inc.', category: 'Stocks', basePrice: 229.23, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'MSFT', name: 'Microsoft Corp.', category: 'Stocks', basePrice: 420.17, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'GOOGL', name: 'Alphabet Inc.', category: 'Stocks', basePrice: 162.48, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'AMZN', name: 'Amazon.com Inc.', category: 'Stocks', basePrice: 186.91, pipSize: 0.01, volatility: 0.18 },
  { symbol: 'TSLA', name: 'Tesla Inc.', category: 'Stocks', basePrice: 248.50, pipSize: 0.01, volatility: 0.4 },
  { symbol: 'NVDA', name: 'NVIDIA Corp.', category: 'Stocks', basePrice: 118.11, pipSize: 0.01, volatility: 0.35 },
  { symbol: 'META', name: 'Meta Platforms Inc.', category: 'Stocks', basePrice: 512.72, pipSize: 0.01, volatility: 0.3 },
  { symbol: 'NFLX', name: 'Netflix Inc.', category: 'Stocks', basePrice: 698.84, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'XAU/USD', name: 'Gold / US Dollar', category: 'Commodities', basePrice: 2408, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'SPX500', name: 'S&P 500 Index', category: 'Indices', basePrice: 5634, pipSize: 0.1, volatility: 1.5 },
];

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.symbol, i]));

// ─── DB instrument sync ────────────────────────────────────────────────────

let dbLoadPromise: Promise<void> | null = null;
let dbLoaded = false;
const dbListeners = new Set<(instruments: Instrument[]) => void>();

export function onInstrumentsChanged(cb: (instruments: Instrument[]) => void): () => void {
  dbListeners.add(cb);
  cb(INSTRUMENTS);
  return () => dbListeners.delete(cb);
}

function emitInstrumentsChanged() {
  const snapshot = [...INSTRUMENTS];
  dbListeners.forEach((cb) => cb(snapshot));
}

function mapDbInstrument(row: DbInstrument): Instrument {
  return {
    symbol: row.symbol,
    name: row.name,
    category: row.category as InstrumentCategory,
    basePrice: Number(row.base_price),
    pipSize: Number(row.pip_size),
    volatility: Number(row.volatility),
    isVisible: row.is_visible,
    adminPrice: row.admin_price != null ? Number(row.admin_price) : null,
    priceOverrideActive: row.price_override_active,
    sortOrder: row.sort_order,
  };
}

/** Load visible instruments from DB, merging into INSTRUMENTS + INSTRUMENT_MAP. Idempotent. */
export function loadInstrumentsFromDB(): Promise<void> {
  if (dbLoadPromise) return dbLoadPromise;
  dbLoadPromise = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_visible_instruments');
      if (error || !data) return;
      const rows = data as DbInstrument[];
      if (!rows.length) return;

      const dbSymbols = new Set(rows.map((r) => r.symbol));
      const merged: Instrument[] = [];

      // Keep hardcoded instruments not in DB (safety fallback)
      for (const inst of INSTRUMENTS) {
        if (!dbSymbols.has(inst.symbol)) merged.push(inst);
      }
      // Add/update from DB
      for (const row of rows) {
        const mapped = mapDbInstrument(row);
        merged.push(mapped);
        INSTRUMENT_MAP.set(mapped.symbol, mapped);
      }

      INSTRUMENTS.length = 0;
      INSTRUMENTS.push(...merged);
      dbLoaded = true;
      forexEngine.syncInstruments(merged);
      emitInstrumentsChanged();
    } catch {
      // ignore — fallback to hardcoded
    } finally {
      dbLoadPromise = null;
    }
  })();
  return dbLoadPromise;
}

/** Force-reload instruments (used after admin changes). */
export async function reloadInstrumentsFromDB(): Promise<void> {
  dbLoaded = false;
  dbLoadPromise = null;
  await loadInstrumentsFromDB();
}

export function isDbInstrumentsLoaded(): boolean {
  return dbLoaded;
}

// ─── Price engine ──────────────────────────────────────────────────────────

type PriceListener = (tick: PriceTick) => void;

class ForexEngine {
  private prices = new Map<string, PriceTick>();
  private listeners = new Map<string, Set<PriceListener>>();
  private globalListeners = new Set<(tick: PriceTick) => void>();
  private intervalId: ReturnType<typeof setInterval> | null = null;

  constructor() {
    INSTRUMENTS.forEach((inst) => {
      const spread = inst.basePrice * (inst.category === 'Crypto' ? 0.0002 : 0.00005);
      this.prices.set(inst.symbol, {
        symbol: inst.symbol,
        bid: inst.basePrice,
        ask: inst.basePrice + spread,
        change: 0,
        high: inst.basePrice,
        low: inst.basePrice,
        timestamp: Date.now(),
      });
    });
  }

  /** Merge DB-loaded instruments into the engine's price map. */
  syncInstruments(instruments: Instrument[]): void {
    for (const inst of instruments) {
      const existing = this.prices.get(inst.symbol);
      if (existing) {
        // Update session open if base price changed significantly
        if (Math.abs(existing.bid - inst.basePrice) / inst.basePrice > 0.3) {
          const spread = inst.basePrice * (inst.category === 'Crypto' ? 0.0002 : 0.00005);
          this.prices.set(inst.symbol, {
            ...existing,
            bid: inst.basePrice,
            ask: inst.basePrice + spread,
            high: Math.max(existing.high, inst.basePrice),
            low: Math.min(existing.low, inst.basePrice),
          });
        }
      } else {
        const spread = inst.basePrice * (inst.category === 'Crypto' ? 0.0002 : 0.00005);
        this.prices.set(inst.symbol, {
          symbol: inst.symbol,
          bid: inst.basePrice,
          ask: inst.basePrice + spread,
          change: 0,
          high: inst.basePrice,
          low: inst.basePrice,
          timestamp: Date.now(),
        });
      }
    }
  }

  start(): void {
    if (this.intervalId) return;
    this.intervalId = setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private tick(): void {
    const now = Date.now();
    this.prices.forEach((price, symbol) => {
      const inst = INSTRUMENT_MAP.get(symbol);
      if (!inst) return;

      const spread = inst.basePrice * (inst.category === 'Crypto' ? 0.0002 : 0.00005);

      let newMid: number;
      let change: number;

      if (inst.priceOverrideActive && inst.adminPrice != null) {
        // Admin price override: pin price to admin value
        newMid = inst.adminPrice;
        const sessionOpen = inst.basePrice;
        change = ((newMid - sessionOpen) / sessionOpen) * 100;
      } else {
        // Geometric brownian motion-ish random walk
        const drift = (Math.random() - 0.5) * 2 * inst.volatility;
        newMid = price.bid + drift;
        const sessionOpen = inst.basePrice;
        change = ((newMid - sessionOpen) / sessionOpen) * 100;
      }

      const updated: PriceTick = {
        symbol,
        bid: newMid,
        ask: newMid + spread,
        change,
        high: Math.max(price.high, newMid),
        low: Math.min(price.low, newMid),
        timestamp: now,
      };

      this.prices.set(symbol, updated);

      // Notify symbol-specific listeners
      const symListeners = this.listeners.get(symbol);
      if (symListeners) symListeners.forEach((fn) => fn(updated));

      // Notify global listeners
      this.globalListeners.forEach((fn) => fn(updated));
    });
  }

  getPrice(symbol: string): PriceTick | undefined {
    return this.prices.get(symbol);
  }

  getAllPrices(): PriceTick[] {
    return Array.from(this.prices.values());
  }

  subscribe(symbol: string, listener: PriceListener): () => void {
    if (!this.listeners.has(symbol)) this.listeners.set(symbol, new Set());
    this.listeners.get(symbol)!.add(listener);
    this.start();

    // Immediately emit current price
    const current = this.prices.get(symbol);
    if (current) listener(current);

    return () => {
      this.listeners.get(symbol)?.delete(listener);
    };
  }

  subscribeAll(listener: (tick: PriceTick) => void): () => void {
    this.globalListeners.add(listener);
    this.start();
    return () => this.globalListeners.delete(listener);
  }
}

export const forexEngine = new ForexEngine();

// ─── Candle generation ─────────────────────────────────────────────────────

/**
 * Generate historical candles for a symbol at a given timeframe, then keep
 * appending live candles as prices update. Returns an array of candles ordered
 * oldest-first.
 */
export function generateCandles(symbol: string, timeframe: Timeframe, count = 120): Candle[] {
  const inst = INSTRUMENT_MAP.get(symbol);
  if (!inst) return [];

  const tfMs = TIMEFRAME_MS[timeframe];
  const now = Date.now();
  const candleStart = Math.floor(now / tfMs) * tfMs;

  const candles: Candle[] = [];
  let prevClose = inst.basePrice;

  for (let i = count - 1; i >= 0; i--) {
    const time = candleStart - i * tfMs;
    const open = prevClose;

    // Simulate intra-candle price movement
    const numSteps = 8;
    let high = open;
    let low = open;
    let close = open;

    for (let s = 0; s < numSteps; s++) {
      const drift = (Math.random() - 0.5) * 2 * inst.volatility * Math.sqrt(tfMs / 60_000);
      close += drift;
      high = Math.max(high, close);
      low = Math.min(low, close);
    }

    const volume = Math.floor(500 + Math.random() * 2000);
    candles.push({ time, open, high, low, close, volume });
    prevClose = close;
  }

  return candles;
}

/**
 * Given existing candles and a new price tick, update the last candle or
 * create a new one if the timeframe boundary has been crossed.
 */
export function updateCandles(candles: Candle[], tick: PriceTick, timeframe: Timeframe): Candle[] {
  if (candles.length === 0) return candles;

  const tfMs = TIMEFRAME_MS[timeframe];
  const candleStart = Math.floor(tick.timestamp / tfMs) * tfMs;
  const last = candles[candles.length - 1];

  if (candleStart === last.time) {
    // Update last candle
    const updated: Candle = {
      ...last,
      high: Math.max(last.high, tick.bid),
      low: Math.min(last.low, tick.bid),
      close: tick.bid,
      volume: last.volume + Math.floor(Math.random() * 50),
    };
    return [...candles.slice(0, -1), updated];
  }

  if (candleStart > last.time) {
    // Start a new candle
    const newCandle: Candle = {
      time: candleStart,
      open: last.close,
      high: Math.max(last.close, tick.bid),
      low: Math.min(last.close, tick.bid),
      close: tick.bid,
      volume: Math.floor(Math.random() * 500),
    };
    return [...candles, newCandle];
  }

  return candles;
}

export function formatPrice(symbol: string, price: number): string {
  const inst = INSTRUMENT_MAP.get(symbol);
  if (!inst) return price.toFixed(5);

  if (inst.category === 'Crypto') {
    return price >= 1000 ? price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : price.toFixed(2);
  }
  if (inst.category === 'Forex') {
    return price.toFixed(5);
  }
  if (inst.category === 'Stocks') {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return price.toFixed(2);
}
