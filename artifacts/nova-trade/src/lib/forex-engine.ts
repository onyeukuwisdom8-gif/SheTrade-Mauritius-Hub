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

import { isSupabaseConfigured, supabase } from '@/lib/supabase';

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
  // Forex
  { symbol: 'EUR/USD', name: 'Euro / US Dollar', category: 'Forex', basePrice: 1.0850, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'GBP/USD', name: 'British Pound / US Dollar', category: 'Forex', basePrice: 1.2650, pipSize: 0.0001, volatility: 0.0004 },
  { symbol: 'USD/JPY', name: 'US Dollar / Japanese Yen', category: 'Forex', basePrice: 156.50, pipSize: 0.01, volatility: 0.03 },
  { symbol: 'AUD/USD', name: 'Australian Dollar / US Dollar', category: 'Forex', basePrice: 0.6580, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'USD/CHF', name: 'US Dollar / Swiss Franc', category: 'Forex', basePrice: 0.8820, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'USD/CAD', name: 'US Dollar / Canadian Dollar', category: 'Forex', basePrice: 1.3680, pipSize: 0.0001, volatility: 0.0004 },
  { symbol: 'NZD/USD', name: 'New Zealand Dollar / US Dollar', category: 'Forex', basePrice: 0.6020, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'EUR/GBP', name: 'Euro / British Pound', category: 'Forex', basePrice: 0.8550, pipSize: 0.0001, volatility: 0.0002 },
  { symbol: 'EUR/JPY', name: 'Euro / Japanese Yen', category: 'Forex', basePrice: 169.80, pipSize: 0.01, volatility: 0.04 },
  { symbol: 'GBP/JPY', name: 'British Pound / Japanese Yen', category: 'Forex', basePrice: 198.10, pipSize: 0.01, volatility: 0.05 },
  { symbol: 'AUD/JPY', name: 'Australian Dollar / Japanese Yen', category: 'Forex', basePrice: 103.20, pipSize: 0.01, volatility: 0.03 },
  { symbol: 'EUR/AUD', name: 'Euro / Australian Dollar', category: 'Forex', basePrice: 1.6480, pipSize: 0.0001, volatility: 0.0004 },
  { symbol: 'EUR/CHF', name: 'Euro / Swiss Franc', category: 'Forex', basePrice: 0.9570, pipSize: 0.0001, volatility: 0.0002 },
  { symbol: 'AUD/NZD', name: 'Australian Dollar / New Zealand Dollar', category: 'Forex', basePrice: 1.0920, pipSize: 0.0001, volatility: 0.0002 },
  { symbol: 'NZD/JPY', name: 'New Zealand Dollar / Japanese Yen', category: 'Forex', basePrice: 94.30, pipSize: 0.01, volatility: 0.03 },
  { symbol: 'GBP/AUD', name: 'British Pound / Australian Dollar', category: 'Forex', basePrice: 1.9210, pipSize: 0.0001, volatility: 0.0005 },
  { symbol: 'GBP/CAD', name: 'British Pound / Canadian Dollar', category: 'Forex', basePrice: 1.7300, pipSize: 0.0001, volatility: 0.0005 },
  { symbol: 'EUR/CAD', name: 'Euro / Canadian Dollar', category: 'Forex', basePrice: 1.4840, pipSize: 0.0001, volatility: 0.0004 },
  { symbol: 'CHF/JPY', name: 'Swiss Franc / Japanese Yen', category: 'Forex', basePrice: 177.40, pipSize: 0.01, volatility: 0.04 },
  { symbol: 'CAD/JPY', name: 'Canadian Dollar / Japanese Yen', category: 'Forex', basePrice: 114.60, pipSize: 0.01, volatility: 0.03 },
  { symbol: 'NZD/CAD', name: 'New Zealand Dollar / Canadian Dollar', category: 'Forex', basePrice: 0.8240, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'GBP/CHF', name: 'British Pound / Swiss Franc', category: 'Forex', basePrice: 1.1150, pipSize: 0.0001, volatility: 0.0004 },
  { symbol: 'AUD/CHF', name: 'Australian Dollar / Swiss Franc', category: 'Forex', basePrice: 0.5810, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'CAD/CHF', name: 'Canadian Dollar / Swiss Franc', category: 'Forex', basePrice: 0.6450, pipSize: 0.0001, volatility: 0.0002 },
  { symbol: 'USD/SGD', name: 'US Dollar / Singapore Dollar', category: 'Forex', basePrice: 1.3450, pipSize: 0.0001, volatility: 0.0002 },
  { symbol: 'USD/HKD', name: 'US Dollar / Hong Kong Dollar', category: 'Forex', basePrice: 7.8200, pipSize: 0.0001, volatility: 0.0001 },
  { symbol: 'USD/SEK', name: 'US Dollar / Swedish Krona', category: 'Forex', basePrice: 10.6500, pipSize: 0.0001, volatility: 0.0008 },
  { symbol: 'USD/NOK', name: 'US Dollar / Norwegian Krone', category: 'Forex', basePrice: 10.8500, pipSize: 0.0001, volatility: 0.0008 },
  { symbol: 'USD/MXN', name: 'US Dollar / Mexican Peso', category: 'Forex', basePrice: 17.1500, pipSize: 0.0001, volatility: 0.0010 },
  { symbol: 'USD/ZAR', name: 'US Dollar / South African Rand', category: 'Forex', basePrice: 18.8500, pipSize: 0.0001, volatility: 0.0012 },
  { symbol: 'USD/TRY', name: 'US Dollar / Turkish Lira', category: 'Forex', basePrice: 32.5000, pipSize: 0.0001, volatility: 0.0020 },
  { symbol: 'USD/CNH', name: 'US Dollar / Chinese Yuan', category: 'Forex', basePrice: 7.2500, pipSize: 0.0001, volatility: 0.0003 },
  { symbol: 'USD/PLN', name: 'US Dollar / Polish Zloty', category: 'Forex', basePrice: 3.9800, pipSize: 0.0001, volatility: 0.0005 },
  { symbol: 'USD/HUF', name: 'US Dollar / Hungarian Forint', category: 'Forex', basePrice: 360.50, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'USD/CZK', name: 'US Dollar / Czech Koruna', category: 'Forex', basePrice: 23.4000, pipSize: 0.0001, volatility: 0.002 },
  { symbol: 'USD/INR', name: 'US Dollar / Indian Rupee', category: 'Forex', basePrice: 83.5000, pipSize: 0.0001, volatility: 0.001 },
  { symbol: 'EUR/TRY', name: 'Euro / Turkish Lira', category: 'Forex', basePrice: 35.1000, pipSize: 0.0001, volatility: 0.0025 },
  { symbol: 'EUR/SEK', name: 'Euro / Swedish Krona', category: 'Forex', basePrice: 11.5500, pipSize: 0.0001, volatility: 0.001 },
  { symbol: 'EUR/NOK', name: 'Euro / Norwegian Krone', category: 'Forex', basePrice: 11.7500, pipSize: 0.0001, volatility: 0.001 },
  { symbol: 'EUR/PLN', name: 'Euro / Polish Zloty', category: 'Forex', basePrice: 4.3100, pipSize: 0.0001, volatility: 0.0005 },
  { symbol: 'EUR/HUF', name: 'Euro / Hungarian Forint', category: 'Forex', basePrice: 390.20, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'USD/THB', name: 'US Dollar / Thai Baht', category: 'Forex', basePrice: 36.8000, pipSize: 0.0001, volatility: 0.002 },

  // Crypto
  { symbol: 'BTC/USD', name: 'Bitcoin / US Dollar', category: 'Crypto', basePrice: 67432, pipSize: 1, volatility: 25 },
  { symbol: 'ETH/USD', name: 'Ethereum / US Dollar', category: 'Crypto', basePrice: 3521, pipSize: 0.1, volatility: 3 },
  { symbol: 'SOL/USD', name: 'Solana / US Dollar', category: 'Crypto', basePrice: 178.45, pipSize: 0.01, volatility: 0.8 },
  { symbol: 'XRP/USD', name: 'Ripple / US Dollar', category: 'Crypto', basePrice: 0.6230, pipSize: 0.0001, volatility: 0.004 },
  { symbol: 'ADA/USD', name: 'Cardano / US Dollar', category: 'Crypto', basePrice: 0.4520, pipSize: 0.0001, volatility: 0.003 },
  { symbol: 'AVAX/USD', name: 'Avalanche / US Dollar', category: 'Crypto', basePrice: 35.60, pipSize: 0.01, volatility: 0.4 },
  { symbol: 'DOT/USD', name: 'Polkadot / US Dollar', category: 'Crypto', basePrice: 7.25, pipSize: 0.01, volatility: 0.08 },
  { symbol: 'DOGE/USD', name: 'Dogecoin / US Dollar', category: 'Crypto', basePrice: 0.1650, pipSize: 0.0001, volatility: 0.002 },
  { symbol: 'LINK/USD', name: 'Chainlink / US Dollar', category: 'Crypto', basePrice: 18.50, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'MATIC/USD', name: 'Polygon / US Dollar', category: 'Crypto', basePrice: 0.7250, pipSize: 0.0001, volatility: 0.006 },
  { symbol: 'SHIB/USD', name: 'Shiba Inu / US Dollar', category: 'Crypto', basePrice: 0.000025, pipSize: 0.000001, volatility: 0.000001 },
  { symbol: 'LTC/USD', name: 'Litecoin / US Dollar', category: 'Crypto', basePrice: 85.40, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'UNI/USD', name: 'Uniswap / US Dollar', category: 'Crypto', basePrice: 7.80, pipSize: 0.01, volatility: 0.1 },
  { symbol: 'ATOM/USD', name: 'Cosmos / US Dollar', category: 'Crypto', basePrice: 8.65, pipSize: 0.01, volatility: 0.09 },
  { symbol: 'XLM/USD', name: 'Stellar / US Dollar', category: 'Crypto', basePrice: 0.1120, pipSize: 0.0001, volatility: 0.001 },
  { symbol: 'ALGO/USD', name: 'Algorand / US Dollar', category: 'Crypto', basePrice: 0.1850, pipSize: 0.0001, volatility: 0.002 },
  { symbol: 'VET/USD', name: 'VeChain / US Dollar', category: 'Crypto', basePrice: 0.0350, pipSize: 0.0001, volatility: 0.0005 },
  { symbol: 'ICP/USD', name: 'Internet Computer / US Dollar', category: 'Crypto', basePrice: 12.40, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'FIL/USD', name: 'Filecoin / US Dollar', category: 'Crypto', basePrice: 5.90, pipSize: 0.01, volatility: 0.08 },
  { symbol: 'SAND/USD', name: 'The Sandbox / US Dollar', category: 'Crypto', basePrice: 0.4550, pipSize: 0.0001, volatility: 0.005 },
  { symbol: 'THETA/USD', name: 'Theta Network / US Dollar', category: 'Crypto', basePrice: 2.15, pipSize: 0.01, volatility: 0.03 },
  { symbol: 'MANA/USD', name: 'Decentraland / US Dollar', category: 'Crypto', basePrice: 0.4320, pipSize: 0.0001, volatility: 0.004 },
  { symbol: 'AAVE/USD', name: 'Aave / US Dollar', category: 'Crypto', basePrice: 88.50, pipSize: 0.01, volatility: 0.8 },
  { symbol: 'EOS/USD', name: 'EOS / US Dollar', category: 'Crypto', basePrice: 0.8250, pipSize: 0.0001, volatility: 0.008 },
  { symbol: 'XTZ/USD', name: 'Tezos / US Dollar', category: 'Crypto', basePrice: 0.9540, pipSize: 0.0001, volatility: 0.01 },
  { symbol: 'NEAR/USD', name: 'NEAR Protocol / US Dollar', category: 'Crypto', basePrice: 7.15, pipSize: 0.01, volatility: 0.1 },
  { symbol: 'FTM/USD', name: 'Fantom / US Dollar', category: 'Crypto', basePrice: 0.8200, pipSize: 0.0001, volatility: 0.01 },
  { symbol: 'GRT/USD', name: 'The Graph / US Dollar', category: 'Crypto', basePrice: 0.3150, pipSize: 0.0001, volatility: 0.004 },
  { symbol: 'GALA/USD', name: 'Gala / US Dollar', category: 'Crypto', basePrice: 0.0450, pipSize: 0.0001, volatility: 0.0008 },
  { symbol: 'CHZ/USD', name: 'Chiliz / US Dollar', category: 'Crypto', basePrice: 0.1250, pipSize: 0.0001, volatility: 0.002 },
  { symbol: 'CRV/USD', name: 'Curve DAO / US Dollar', category: 'Crypto', basePrice: 0.4500, pipSize: 0.0001, volatility: 0.006 },
  { symbol: 'ENJ/USD', name: 'Enjin Coin / US Dollar', category: 'Crypto', basePrice: 0.3100, pipSize: 0.0001, volatility: 0.004 },
  { symbol: 'AXS/USD', name: 'Axie Infinity / US Dollar', category: 'Crypto', basePrice: 7.50, pipSize: 0.01, volatility: 0.08 },
  { symbol: 'MKR/USD', name: 'Maker / US Dollar', category: 'Crypto', basePrice: 2840.00, pipSize: 0.1, volatility: 25 },

  // Stocks
  { symbol: 'AAPL', name: 'Apple Inc.', category: 'Stocks', basePrice: 229.23, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'MSFT', name: 'Microsoft Corp.', category: 'Stocks', basePrice: 420.17, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'GOOGL', name: 'Alphabet Inc.', category: 'Stocks', basePrice: 162.48, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'AMZN', name: 'Amazon.com Inc.', category: 'Stocks', basePrice: 186.91, pipSize: 0.01, volatility: 0.18 },
  { symbol: 'TSLA', name: 'Tesla Inc.', category: 'Stocks', basePrice: 248.50, pipSize: 0.01, volatility: 0.4 },
  { symbol: 'NVDA', name: 'NVIDIA Corp.', category: 'Stocks', basePrice: 118.11, pipSize: 0.01, volatility: 0.35 },
  { symbol: 'META', name: 'Meta Platforms Inc.', category: 'Stocks', basePrice: 512.72, pipSize: 0.01, volatility: 0.3 },
  { symbol: 'NFLX', name: 'Netflix Inc.', category: 'Stocks', basePrice: 698.84, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'AMD', name: 'Advanced Micro Devices', category: 'Stocks', basePrice: 165.20, pipSize: 0.01, volatility: 0.3 },
  { symbol: 'INTC', name: 'Intel Corporation', category: 'Stocks', basePrice: 34.50, pipSize: 0.01, volatility: 0.1 },
  { symbol: 'CRM', name: 'Salesforce Inc.', category: 'Stocks', basePrice: 285.40, pipSize: 0.01, volatility: 0.25 },
  { symbol: 'PYPL', name: 'PayPal Holdings', category: 'Stocks', basePrice: 65.30, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'ADBE', name: 'Adobe Inc.', category: 'Stocks', basePrice: 480.20, pipSize: 0.01, volatility: 0.35 },
  { symbol: 'CSCO', name: 'Cisco Systems', category: 'Stocks', basePrice: 48.90, pipSize: 0.01, volatility: 0.08 },
  { symbol: 'PEP', name: 'PepsiCo Inc.', category: 'Stocks', basePrice: 172.50, pipSize: 0.01, volatility: 0.1 },
  { symbol: 'AVGO', name: 'Broadcom Inc.', category: 'Stocks', basePrice: 1420.50, pipSize: 0.01, volatility: 1.5 },
  { symbol: 'QCOM', name: 'Qualcomm Inc.', category: 'Stocks', basePrice: 195.40, pipSize: 0.01, volatility: 0.25 },
  { symbol: 'TXN', name: 'Texas Instruments', category: 'Stocks', basePrice: 175.80, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'AMAT', name: 'Applied Materials', category: 'Stocks', basePrice: 210.30, pipSize: 0.01, volatility: 0.3 },
  { symbol: 'MU', name: 'Micron Technology', category: 'Stocks', basePrice: 125.60, pipSize: 0.01, volatility: 0.25 },
  { symbol: 'LRCX', name: 'Lam Research Corp', category: 'Stocks', basePrice: 940.20, pipSize: 0.01, volatility: 0.8 },
  { symbol: 'INTU', name: 'Intuit Inc.', category: 'Stocks', basePrice: 615.40, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'IBM', name: 'International Business Machines', category: 'Stocks', basePrice: 170.20, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'ASML', name: 'ASML Holding NV', category: 'Stocks', basePrice: 950.30, pipSize: 0.01, volatility: 0.9 },
  { symbol: 'KLAC', name: 'KLA Corporation', category: 'Stocks', basePrice: 720.50, pipSize: 0.01, volatility: 0.6 },
  { symbol: 'NXPI', name: 'NXP Semiconductors', category: 'Stocks', basePrice: 265.80, pipSize: 0.01, volatility: 0.3 },
  { symbol: 'SNPS', name: 'Synopsys Inc.', category: 'Stocks', basePrice: 580.40, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'MCHP', name: 'Microchip Technology', category: 'Stocks', basePrice: 95.20, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'MRVL', name: 'Marvell Technology', category: 'Stocks', basePrice: 72.40, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'ADI', name: 'Analog Devices', category: 'Stocks', basePrice: 230.50, pipSize: 0.01, volatility: 0.25 },
  { symbol: 'SWKS', name: 'Skyworks Solutions', category: 'Stocks', basePrice: 105.60, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'MPWR', name: 'Monolithic Power Systems', category: 'Stocks', basePrice: 710.20, pipSize: 0.01, volatility: 0.7 },
  { symbol: 'ON', name: 'ON Semiconductor', category: 'Stocks', basePrice: 75.30, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'TER', name: 'Teradyne Inc.', category: 'Stocks', basePrice: 110.80, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'QRVO', name: 'Qorvo Inc.', category: 'Stocks', basePrice: 115.40, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'SLAB', name: 'Silicon Laboratories', category: 'Stocks', basePrice: 135.20, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'CRUS', name: 'Cirrus Logic', category: 'Stocks', basePrice: 120.50, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'POWI', name: 'Power Integrations', category: 'Stocks', basePrice: 78.40, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'LSCC', name: 'Lattice Semiconductor', category: 'Stocks', basePrice: 70.50, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'DIOD', name: 'Diodes Incorporated', category: 'Stocks', basePrice: 72.80, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'RMBS', name: 'Rambus Inc.', category: 'Stocks', basePrice: 65.30, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'SIMO', name: 'Silicon Motion', category: 'Stocks', basePrice: 75.60, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'MTSI', name: 'MACOM Technology', category: 'Stocks', basePrice: 110.40, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'AOSL', name: 'Alpha and Omega Semiconductor', category: 'Stocks', basePrice: 35.20, pipSize: 0.01, volatility: 0.1 },
  { symbol: 'FORM', name: 'FormFactor Inc.', category: 'Stocks', basePrice: 42.50, pipSize: 0.01, volatility: 0.1 },
  { symbol: 'PI', name: 'Impinj Inc.', category: 'Stocks', basePrice: 145.80, pipSize: 0.01, volatility: 0.25 },
  { symbol: 'SYNA', name: 'Synaptics Inc.', category: 'Stocks', basePrice: 95.60, pipSize: 0.01, volatility: 0.15 },
  { symbol: 'SMTC', name: 'Semtech Corporation', category: 'Stocks', basePrice: 45.30, pipSize: 0.01, volatility: 0.1 },
  { symbol: 'CEVA', name: 'CEVA Inc.', category: 'Stocks', basePrice: 22.40, pipSize: 0.01, volatility: 0.05 },
  { symbol: 'JPM', name: 'JPMorgan Chase', category: 'Stocks', basePrice: 195.20, pipSize: 0.01, volatility: 0.2 },
  { symbol: 'BAC', name: 'Bank of America', category: 'Stocks', basePrice: 38.50, pipSize: 0.01, volatility: 0.08 },
  { symbol: 'WFC', name: 'Wells Fargo', category: 'Stocks', basePrice: 58.20, pipSize: 0.01, volatility: 0.1 },

  // Commodities & Indices (Existing ones to preserve)
  { symbol: 'XAU/USD', name: 'Gold / US Dollar', category: 'Commodities', basePrice: 2408, pipSize: 0.01, volatility: 0.5 },
  { symbol: 'SPX500', name: 'S&P 500 Index', category: 'Indices', basePrice: 5634, pipSize: 0.1, volatility: 1.5 },
];

/** Symbols are keyed without punctuation at the engine boundary. */
export function normalizeSymbol(symbol: string): string {
  return symbol.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [normalizeSymbol(i.symbol), i]));

function displaySymbol(symbol: string): string {
  return INSTRUMENT_MAP.get(normalizeSymbol(symbol))?.symbol ?? symbol;
}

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
  const rawCategory = row.category.trim().toLowerCase();
  const category: InstrumentCategory = rawCategory === 'forex' ? 'Forex'
    : rawCategory === 'crypto' ? 'Crypto'
      : rawCategory === 'stocks' || rawCategory === 'stock' ? 'Stocks'
        : rawCategory === 'commodities' || rawCategory === 'commodity' ? 'Commodities'
          : rawCategory === 'indices' || rawCategory === 'index' ? 'Indices'
            : row.category as InstrumentCategory;
  const canonicalSymbol = normalizeSymbol(row.symbol);
  const displaySymbol = category === 'Forex' && /^[A-Z]{6}$/.test(canonicalSymbol)
    ? `${canonicalSymbol.slice(0, 3)}/${canonicalSymbol.slice(3)}`
    : row.symbol;
  return {
    symbol: displaySymbol,
    name: row.name,
    category,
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
  if (!isSupabaseConfigured) return Promise.resolve();
  if (dbLoadPromise) return dbLoadPromise;
  dbLoadPromise = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_visible_instruments');
      if (error || !data) return;
      const rows = data as DbInstrument[];
      if (!rows.length) return;

       const dbSymbols = new Set(rows.map((r) => normalizeSymbol(r.symbol)));
      const merged: Instrument[] = [];

      // Keep hardcoded instruments not in DB (safety fallback)
      for (const inst of INSTRUMENTS) {
         if (!dbSymbols.has(normalizeSymbol(inst.symbol))) merged.push(inst);
      }
      // Add/update from DB
      for (const row of rows) {
        const mapped = mapDbInstrument(row);
        merged.push(mapped);
         INSTRUMENT_MAP.set(normalizeSymbol(mapped.symbol), mapped);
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

export interface MarketControlSnapshot {
  symbol: string;
  direction: 'buy' | 'sell' | 'neutral' | 'real' | 'smart';
  volatility: number;
  tickIntervalMs: number;
  targetPrice: number | null;
  expiresAt: number | null;
}

export type StreamConnectionState = 'idle' | 'connecting' | 'connected' | 'fallback';

class ForexEngine {
  private prices = new Map<string, PriceTick>();
  private listeners = new Map<string, Set<PriceListener>>();
  private globalListeners = new Set<(tick: PriceTick) => void>();
  private candleStore = new Map<string, Candle[]>();
  private candleListeners = new Map<string, Set<(candles: Candle[]) => void>>();
  private controls = new Map<string, MarketControlSnapshot>();
  private controlListeners = new Map<string, Set<(control: MarketControlSnapshot) => void>>();
  private connectionListeners = new Set<(state: StreamConnectionState) => void>();
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private socketGeneration = 0;
  private streamState: StreamConnectionState = 'idle';
  private streamUnavailable = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollInFlight = false;
  private pollCursor = 0;

  constructor() {
    INSTRUMENTS.forEach((inst) => {
      const key = normalizeSymbol(inst.symbol);
      const spread = inst.basePrice * (inst.category === 'Crypto' ? 0.0002 : 0.00005);
      this.prices.set(key, {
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
      const key = normalizeSymbol(inst.symbol);
      INSTRUMENT_MAP.set(key, inst);
      const existing = this.prices.get(key);
      if (existing) {
        // Update session open if base price changed significantly
        if (Math.abs(existing.bid - inst.basePrice) / inst.basePrice > 0.3) {
          const spread = inst.basePrice * (inst.category === 'Crypto' ? 0.0002 : 0.00005);
          this.prices.set(key, {
            ...existing,
            symbol: inst.symbol,
            bid: inst.basePrice,
            ask: inst.basePrice + spread,
            high: Math.max(existing.high, inst.basePrice),
            low: Math.min(existing.low, inst.basePrice),
          });
        }
      } else {
        const spread = inst.basePrice * (inst.category === 'Crypto' ? 0.0002 : 0.00005);
        this.prices.set(key, {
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
    this.sendSubscriptions();
  }

  start(): void {
    if (this.intervalId) return;
    this.intervalId = setInterval(() => this.tick(), 1000);
    // The old tape was a synthetic WebSocket on a host that no longer
    // exists (404 Application not found), freezing every current price
    // at its seed with no fallback. Poll real prices from our own API
    // instead, updating quotes in place (no page refresh).
    this.streamUnavailable = true;
    void this.pollRealPrices();
    this.pollTimer = setInterval(() => void this.pollRealPrices(), 10000);
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.socketGeneration += 1;
    this.socket?.close();
    this.socket = null;
    this.setStreamState('idle');
  }

  private tick(): void {
    // Preserve the last authoritative quote while disconnected. Advancing a
    // second local random walk here causes a visible jump when the shared
    // server stream reconnects and makes different browser tabs disagree.
    if (!this.streamUnavailable) return;
  }

  getPrice(symbol: string): PriceTick | undefined {
    return this.prices.get(normalizeSymbol(symbol));
  }

  getAllPrices(): PriceTick[] {
    return Array.from(this.prices.values());
  }

  subscribe(symbol: string, listener: PriceListener): () => void {
    const key = normalizeSymbol(symbol);
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key)!.add(listener);
    this.start();

    // Immediately emit current price
    const current = this.prices.get(key);
    if (current) listener(current);

    return () => {
      this.listeners.get(key)?.delete(listener);
    };
  }

  subscribeAll(listener: (tick: PriceTick) => void): () => void {
    this.globalListeners.add(listener);
    this.start();
    // Immediately replay the last known quote for every instrument so a new
    // subscriber (e.g. the Place Order panel) never sits on
    // "Waiting for quotes..." while the first stream tick is in flight.
    // These are the engine's seeded/last quotes; order execution still uses
    // the server-authoritative quote, never these display values.
    this.prices.forEach((tick) => listener(tick));
    return () => this.globalListeners.delete(listener);
  }

  subscribeCandles(symbol: string, listener: (candles: Candle[]) => void): () => void {
    const key = normalizeSymbol(symbol);
    if (!this.candleListeners.has(key)) this.candleListeners.set(key, new Set());
    this.candleListeners.get(key)!.add(listener);
    this.start();
    const current = this.getCandles(symbol, '1m');
    if (current.length) {
      listener(current);
    } else {
      const fallback = generateCandles(displaySymbol(symbol), '1m');
      this.candleStore.set(key, fallback);
      listener([...fallback]);
    }
    return () => this.candleListeners.get(key)?.delete(listener);
  }

  subscribeControl(symbol: string, listener: (control: MarketControlSnapshot) => void): () => void {
    const key = normalizeSymbol(symbol);
    if (!this.controlListeners.has(key)) this.controlListeners.set(key, new Set());
    this.controlListeners.get(key)!.add(listener);
    this.start();
    listener(this.controls.get(key) ?? this.defaultControl(displaySymbol(symbol)));
    return () => this.controlListeners.get(key)?.delete(listener);
  }

  subscribeConnection(listener: (state: StreamConnectionState) => void): () => void {
    this.connectionListeners.add(listener);
    listener(this.streamState);
    this.start();
    return () => this.connectionListeners.delete(listener);
  }

  getConnectionState(): StreamConnectionState {
    return this.streamState;
  }

  getCandles(symbol: string, timeframe: Timeframe = '1m'): Candle[] {
    const source = this.candleStore.get(normalizeSymbol(symbol));
    if (!source?.length) return [];
    const tfMs = TIMEFRAME_MS[timeframe];
    const grouped = new Map<number, Candle>();
    for (const candle of source) {
      const time = Math.floor(candle.time / tfMs) * tfMs;
      const previous = grouped.get(time);
      grouped.set(time, previous ? {
        time,
        open: previous.open,
        high: Math.max(previous.high, candle.high),
        low: Math.min(previous.low, candle.low),
        close: candle.close,
        volume: previous.volume + candle.volume,
      } : { ...candle, time });
    }
    return [...grouped.values()].sort((a, b) => a.time - b.time);
  }

  private defaultControl(symbol: string): MarketControlSnapshot {
    return { symbol: displaySymbol(symbol), direction: 'neutral', volatility: 1, tickIntervalMs: 1000, targetPrice: null, expiresAt: null };
  }

  private setStreamState(state: StreamConnectionState): void {
    if (this.streamState === state) return;
    this.streamState = state;
    this.connectionListeners.forEach((listener) => listener(state));
  }

  private publishTick(key: string, tick: PriceTick): void {
    this.prices.set(key, tick);
    this.listeners.get(key)?.forEach((listener) => listener(tick));
    this.globalListeners.forEach((listener) => listener(tick));
  }

  private publishCandles(key: string, candles: Candle[]): void {
    const ordered = [...candles].sort((a, b) => a.time - b.time).slice(-300);
    this.candleStore.set(key, ordered);
    this.candleListeners.get(key)?.forEach((listener) => listener([...ordered]));
  }

  private upsertStreamCandle(key: string, raw: Partial<Candle>): void {
    const time = Number(raw.time);
    if (!Number.isFinite(time)) return;
    const candle: Candle = {
      time: time < 1e12 ? time * 1000 : time,
      open: Number(raw.open),
      high: Number(raw.high),
      low: Number(raw.low),
      close: Number(raw.close),
      volume: Number(raw.volume ?? 0),
    };
    if (![candle.open, candle.high, candle.low, candle.close].every(Number.isFinite)) return;
    const candles = [...(this.candleStore.get(key) ?? [])];
    const index = candles.findIndex((item) => item.time === candle.time);
    if (index >= 0) candles[index] = candle;
    else candles.push(candle);
    this.publishCandles(key, candles);
  }

  private applyControl(key: string, raw: any): void {
    if (!raw || typeof raw !== 'object') return;
    const control: MarketControlSnapshot = {
      symbol: displaySymbol(raw.symbol ?? key),
      direction: ['buy', 'sell', 'neutral', 'real', 'smart'].includes(raw.direction) ? raw.direction : 'neutral',
      volatility: Number(raw.volatility ?? 1),
      tickIntervalMs: Number(raw.tickIntervalMs ?? raw.tick_interval_ms ?? 1000),
      targetPrice: Number.isFinite(Number(raw.targetPrice ?? raw.target_price))
        ? Number(raw.targetPrice ?? raw.target_price) : null,
      expiresAt: raw.expiresAt || raw.expires_at ? new Date(raw.expiresAt ?? raw.expires_at).getTime() : null,
    };
    this.controls.set(key, control);
    this.controlListeners.get(key)?.forEach((listener) => listener(control));
  }

  private handleStreamMessage(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const message = raw as any;
    const symbols = Array.isArray(message.symbols) ? message.symbols : [message.symbol];
    const key = normalizeSymbol(message.symbol ?? symbols[0] ?? '');
    if (!key) return;
    if (message.type === 'snapshot') {
      if (Array.isArray(message.candles)) this.publishCandles(key, message.candles.map((c: Partial<Candle>) => ({
        ...c,
        time: Number(c.time) < 1e12 ? Number(c.time) * 1000 : Number(c.time),
      })));
      if (message.control) this.applyControl(key, message.control);
      if (Number.isFinite(Number(message.price))) this.applyPrice(key, Number(message.price), message);
    } else if (message.type === 'tick') {
      if (message.candle) this.upsertStreamCandle(key, message.candle);
      if (Number.isFinite(Number(message.price))) this.applyPrice(key, Number(message.price), message);
      if (message.control) this.applyControl(key, message.control);
    } else if (message.type === 'control') {
      this.applyControl(key, message.control);
    }
  }

  private applyPrice(key: string, price: number, message: any): void {
    const previous = this.prices.get(key);
    const inst = INSTRUMENT_MAP.get(key);
    if (!inst || !Number.isFinite(price)) return;
    const spread = previous ? Math.max(0, previous.ask - previous.bid) : inst.basePrice * 0.00005;
    const sessionOpen = (message?.previousClose && message.previousClose > 0 ? message.previousClose : inst.basePrice);
    this.publishTick(key, {
      symbol: inst.symbol,
      bid: price,
      ask: Number.isFinite(Number(message.ask)) ? Number(message.ask) : price + spread,
      change: ((price - sessionOpen) / sessionOpen) * 100,
      high: Math.max(previous?.high ?? price, Number(message.high) || price),
      low: Math.min(previous?.low ?? price, Number(message.low) || price),
      timestamp: Date.now(),
    });
  }

  private sendSubscriptions(): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    const symbols = [...INSTRUMENT_MAP.values()].map((instrument) => normalizeSymbol(instrument.symbol));
    if (!symbols.length) return;
    // `symbols` is the current protocol. Including `symbol` keeps this
    // client usable against the older one-symbol server during rollout.
    this.socket.send(JSON.stringify({ type: 'subscribe', symbols, symbol: symbols[0] }));
  }

  private async pollRealPrices() {
    if (this.pollInFlight || typeof fetch === "undefined") return;
    this.pollInFlight = true;
    try {
      const priority = ["EUR/USD","GBP/USD","USD/JPY","USD/CHF","AUD/USD","USD/CAD","NZD/USD","EUR/GBP","EUR/JPY","GBP/JPY","XAU/USD","XAG/USD","WTI/USD","BTC/USD","ETH/USD","SOL/USD","XRP/USD","DOGE/USD","US30","US500","USTEC","UK100","GER40","AAPL","MSFT","NVDA","AMZN","TSLA"];
      const wanted = new Set<string>(priority);
      for (const key of this.listeners.keys()) { const inst = INSTRUMENT_MAP.get(key); if (inst) wanted.add(inst.symbol); }
      const all = INSTRUMENTS.map((i) => i.symbol).filter((x) => !wanted.has(x));
      const batch = all.slice(this.pollCursor, this.pollCursor + 20);
      this.pollCursor = all.length ? (this.pollCursor + 20) % all.length : 0;
      const symbols = [...wanted, ...batch].slice(0, 48);
      const res = await fetch(`/api/nova/market-prices?symbols=${encodeURIComponent(symbols.join(","))}`, { headers: { Accept: "application/json" } });
      if (!res.ok) return;
      const body = await res.json().catch(() => null) as { prices?: Array<{ symbol: string; price: number; previousClose: number | null; asOf: string }> } | null;
      if (!body?.prices?.length) return;
      for (const q of body.prices) {
        if (!Number.isFinite(q.price) || q.price <= 0) continue;
        this.applyPrice(normalizeSymbol(q.symbol), q.price, { previousClose: q.previousClose ?? undefined, timestamp: Date.parse(q.asOf) || Date.now() });
      }
    } catch {
      // Keep the last real quote; next 10s poll retries. Never invent movement.
    } finally { this.pollInFlight = false; }
  }

  private ensureSocket(): void {
    if (typeof window === 'undefined' || this.socket || this.reconnectTimer || this.streamState === 'connecting') return;
    this.setStreamState('connecting');
    const generation = ++this.socketGeneration;
    fetch('/api/nova/market-stream-ticket', { credentials: 'include', cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error(`Market stream ticket failed (${response.status})`);
        return response.json();
      })
      .then((body) => {
        if (generation !== this.socketGeneration || !body?.ticket) throw new Error('Market stream ticket was empty');
        // The Cloudflare Pages Functions proxy (/api/*) only forwards plain
        // HTTP: it cannot complete a WebSocket upgrade, so a stream opened
        // through the Pages host never connects and the Place Order panel
        // sits on "Waiting for quotes..." forever. Open the stream directly
        // against the Railway backend instead. The ticket is issued and
        // validated by that same backend, so this changes only the
        // transport, not the auth. Override with VITE_MARKET_STREAM_ORIGIN
        // (e.g. ws://localhost:PORT) for local development.
        const configuredOrigin = (import.meta.env.VITE_MARKET_STREAM_ORIGIN as string | undefined)?.trim();
        const streamBase = (configuredOrigin && configuredOrigin !== '' ? configuredOrigin : 'wss://shetrade-mauritius-hub-production.up.railway.app').replace(/\/$/, '');
        const socket = new WebSocket(`${streamBase}${body.path || '/api/market-stream'}?ticket=${encodeURIComponent(body.ticket)}`);
        this.socket = socket;
        socket.onopen = () => {
          if (generation !== this.socketGeneration) return;
          this.reconnectAttempt = 0;
          this.streamUnavailable = false;
          this.setStreamState('connected');
          this.sendSubscriptions();
        };
        socket.onmessage = (event) => {
          try { this.handleStreamMessage(JSON.parse(String(event.data))); } catch { /* ignore malformed stream frames */ }
        };
        socket.onerror = () => socket.close();
        socket.onclose = () => {
          if (generation !== this.socketGeneration) return;
          this.socket = null;
          this.streamUnavailable = true;
          this.setStreamState('fallback');
          this.scheduleReconnect();
        };
      })
      .catch(() => {
        if (generation !== this.socketGeneration) return;
        this.streamUnavailable = true;
        this.setStreamState('fallback');
        this.scheduleReconnect();
      });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.intervalId) return;
    const delay = Math.min(15_000, 1_000 * 2 ** Math.min(this.reconnectAttempt++, 4));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureSocket();
    }, delay);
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
  const inst = INSTRUMENT_MAP.get(normalizeSymbol(symbol));
  if (!inst) return [];
  const shared = forexEngine.getCandles(symbol, timeframe);
  if (shared.length) return shared.slice(-count);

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
       volume: last.volume + 1,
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
       volume: 1,
    };
    return [...candles, newCandle];
  }

  return candles;
}

export function formatPrice(symbol: string, price: number): string {
  const inst = INSTRUMENT_MAP.get(normalizeSymbol(symbol));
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
