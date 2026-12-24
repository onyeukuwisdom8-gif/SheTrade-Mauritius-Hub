// Real market prices for the dashboard / Company Panel current-price displays.
//
// Root cause of the frozen price: the browser only had a WebSocket to a
// Railway host that now returns 404 "Application not found", and there was
// no REST fallback, so the engine kept its seeded quotes forever. The old
// stream was also a synthetic random walk. This module never invents a
// price: it returns TwelveData when a key is configured, otherwise the
// real Yahoo Finance chart feed already used elsewhere in this codebase
// (see mamba-prices.ts), with the upstream timestamp on every quote.

export interface MarketPrice {
  symbol: string;
  price: number;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  asOf: string;
  source: "twelvedata" | "yahoo";
  stale: boolean;
}

const CACHE_TTL_MS = 8_000;
const cache = new Map<string, { at: number; value: MarketPrice }>();

const CRYPTO = new Set(["BTC","ETH","SOL","XRP","ADA","DOGE","LTC","DOT","LINK","AVAX","MATIC","UNI","ATOM","XLM","BCH","NEAR","APT","ARB","OP","INJ","SUI","PEPE","SHIB","TRX","TON","BNB"]);
const SPECIAL: Record<string, string> = {
  "XAU/USD": "GC=F", "XAG/USD": "SI=F", "XPT/USD": "PL=F", "XPD/USD": "PA=F",
  "WTI/USD": "CL=F", "BRENT/USD": "BZ=F", "NATGAS/USD": "NG=F", "COPPER/USD": "HG=F",
  "US30": "^DJI", "US500": "^GSPC", "USTEC": "^IXIC", "NAS100": "^NDX",
  "UK100": "^FTSE", "GER40": "^GDAXI", "FRA40": "^FCHI", "JPN225": "^N225",
  "AUS200": "^AXJO", "HK50": "^HSI", "EU50": "^STOXX50E", "ESP35": "^IBEX",
  "ITA40": "^FTSEMIB", "SUI20": "^SSMI", "VIX": "^VIX", "DXY": "DX-Y.NYB",
};

export function toYahooSymbol(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  if (SPECIAL[s]) return SPECIAL[s];
  if (s.includes("/")) {
    const [base, quote] = s.split("/");
    if (CRYPTO.has(base)) return `${base}-${quote === "USDT" ? "USD" : quote}`;
    return `${base}${quote}=X`;
  }
  return s.replace(".", "-");
}

async function fetchYahoo(symbol: string): Promise<MarketPrice | null> {
  const yahoo = toYahooSymbol(symbol);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo)}?interval=1m&range=1d`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; SheTrade/1.0)", Accept: "application/json" },
    signal: AbortSignal.timeout(7_000),
  });
  if (!res.ok) return null;
  const body: any = await res.json().catch(() => null);
  const meta = body?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice);
  if (!Number.isFinite(price) || price <= 0) return null;
  const prevRaw = Number(meta?.previousClose ?? meta?.chartPreviousClose);
  const previousClose = Number.isFinite(prevRaw) && prevRaw > 0 ? prevRaw : null;
  const ts = Number(meta?.regularMarketTime);
  return {
    symbol,
    price,
    previousClose,
    change: previousClose ? price - previousClose : null,
    changePercent: previousClose ? ((price - previousClose) / previousClose) * 100 : null,
    asOf: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : new Date().toISOString(),
    source: "yahoo",
    stale: false,
  };
}

async function fetchTwelveData(symbols: string[]): Promise<Map<string, MarketPrice>> {
  const out = new Map<string, MarketPrice>();
  const key = process.env.TWELVEDATA_API_KEY || process.env.TWELVE_DATA_API_KEY;
  if (!key || symbols.length === 0) return out;
  // TwelveData /price accepts a comma list; indices in this app use broker
  // names (US500 etc.) that TwelveData does not share, so only send
  // pair/ticker shaped symbols and let Yahoo cover the rest.
  const eligible = symbols.filter((s) => /^[A-Z]{3,5}\/(USD|EUR|GBP|JPY|CHF|AUD|CAD|NZD)$/.test(s) || /^[A-Z]{1,5}$/.test(s));
  if (eligible.length === 0) return out;
  try {
    const url = `https://api.twelvedata.com/price?symbol=${encodeURIComponent(eligible.join(","))}&apikey=${encodeURIComponent(key)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7_000) });
    if (!res.ok) return out;
    const body: any = await res.json().catch(() => null);
    if (!body || body.status === "error") return out;
    const now = new Date().toISOString();
    const put = (sym: string, raw: any) => {
      const price = Number(raw?.price);
      if (Number.isFinite(price) && price > 0) {
        out.set(sym, { symbol: sym, price, previousClose: null, change: null, changePercent: null, asOf: now, source: "twelvedata", stale: false });
      }
    };
    if (eligible.length === 1) put(eligible[0], body);
    else for (const sym of eligible) put(sym, body[sym]);
  } catch { /* fall through to Yahoo */ }
  return out;
}

export async function getMarketPrices(requested: string[]): Promise<{ prices: MarketPrice[]; missing: string[] }> {
  const symbols = [...new Set(requested.map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, 48);
  const now = Date.now();
  const fresh: MarketPrice[] = [];
  const need: string[] = [];
  for (const s of symbols) {
    const hit = cache.get(s);
    if (hit && now - hit.at < CACHE_TTL_MS) fresh.push(hit.value);
    else need.push(s);
  }
  const twelve = await fetchTwelveData(need);
  const fetched = new Map<string, MarketPrice>();
  for (const [s, v] of twelve) fetched.set(s, v);
  const rest = need.filter((s) => !fetched.has(s));
  // Bounded concurrency so a 48-symbol batch cannot stampede the upstream.
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(8, rest.length) }, async () => {
    while (i < rest.length) {
      const s = rest[i++];
      try { const v = await fetchYahoo(s); if (v) fetched.set(s, v); } catch { /* stale/missing below */ }
    }
  }));
  const prices = [...fresh];
  const missing: string[] = [];
  for (const s of need) {
    const v = fetched.get(s);
    if (v) { cache.set(s, { at: now, value: v }); prices.push(v); continue; }
    const old = cache.get(s);
    if (old) prices.push({ ...old.value, stale: true });
    else missing.push(s);
  }
  prices.sort((a, b) => symbols.indexOf(a.symbol) - symbols.indexOf(b.symbol));
  return { prices, missing };
}
