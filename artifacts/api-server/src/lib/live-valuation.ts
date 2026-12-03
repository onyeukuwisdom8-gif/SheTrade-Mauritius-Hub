import { getCurrentMarketQuote } from "../market-stream";

const SCALE = 8n;
const BASE = 10n ** SCALE;

function units(value: unknown, label: string): bigint {
  const raw = String(value ?? "0").trim();
  if (!/^-?(?:\d+)(?:\.\d{1,8})?$/.test(raw)) {
    throw new Error(`${label} must be a finite decimal number.`);
  }
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [whole, fraction = ""] = unsigned.split(".");
  const result = BigInt(whole) * BASE + BigInt(fraction.padEnd(Number(SCALE), "0") || "0");
  return negative ? -result : result;
}

function product(left: bigint, right: bigint) {
  const sign = (left < 0n) !== (right < 0n) ? -1n : 1n;
  const absolute = (left < 0n ? -left : left) * (right < 0n ? -right : right);
  return sign * ((absolute + BASE / 2n) / BASE);
}

function text(value: bigint) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / BASE;
  const fraction = (absolute % BASE).toString().padStart(Number(SCALE), "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

function numberValue(value: bigint) {
  return Number(text(value));
}

export interface LiveValuationPosition {
  id: string;
  symbol: string;
  side: "long" | "short";
  size: number;
  entry_price: number;
  mark_price: number;
  bid: number;
  ask: number;
  market_value: number;
  reserved_funds: number;
  unrealized_pnl: number;
}

export interface LiveValuation {
  generated_at: string;
  cash_balance: number;
  available_balance: number;
  trading_balance: number;
  reserved_funds: number;
  market_value: number;
  unrealized_pnl: number;
  realized_pnl: number;
  total_pnl: number;
  equity: number;
  positions: LiveValuationPosition[];
}

export function calculateLiveValuation(
  positions: Array<Record<string, any>>,
  portfolio: Record<string, any>,
  userId: string,
): LiveValuation {
  let reservedFunds = 0n;
  let marketValue = 0n;
  let unrealizedPnl = 0n;
  const valuedPositions: LiveValuationPosition[] = [];

  for (const position of positions) {
    if (String(position.status ?? "").toLowerCase() !== "open") continue;
    const side = position.side === "buy" ? "long" : position.side === "sell" ? "short" : position.side;
    if (side !== "long" && side !== "short") continue;
    const symbol = String(position.symbol ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!symbol) continue;
    const size = units(position.size, "Position size");
    const entryPrice = units(position.entryPrice, "Entry price");
    const quote = getCurrentMarketQuote(symbol, userId);
    const bid = units(String(quote.bid), "Bid price");
    const ask = units(String(quote.ask), "Ask price");
    const mark = side === "long" ? bid : ask;
    const pnl = side === "long"
      ? product(mark - entryPrice, size)
      : product(entryPrice - mark, size);
    const metadata = position.metadata && typeof position.metadata === "object" ? position.metadata : {};
    const computedReserved = product(entryPrice, size);
    const configuredReserved = metadata.reservedMargin ?? metadata.margin;
    let reserved = computedReserved;
    if (configuredReserved != null) {
      try {
        reserved = units(configuredReserved, "Reserved funds");
      } catch {
        // Legacy positions can contain non-numeric margin metadata. Keep the
        // valuation available by using the deterministic entry-value reserve;
        // settlement still uses the persisted position accounting.
        reserved = computedReserved;
      }
    }

    reservedFunds += reserved;
    marketValue += product(mark, size);
    unrealizedPnl += pnl;
    valuedPositions.push({
      id: String(position.id),
      symbol,
      side,
      size: numberValue(size),
      entry_price: numberValue(entryPrice),
      mark_price: numberValue(mark),
      bid: numberValue(bid),
      ask: numberValue(ask),
      market_value: numberValue(product(mark, size)),
      reserved_funds: numberValue(reserved),
      unrealized_pnl: numberValue(pnl),
    });
  }

  const cash = units(portfolio.cashBalance ?? "0", "Cash balance");
  const available = units(portfolio.availableBalance ?? portfolio.cashBalance ?? "0", "Available balance");
  const trading = units(portfolio.tradingBalance ?? "0", "Trading balance");
  const realized = units(portfolio.totalProfit ?? "0", "Realized P/L");
  const totalPnl = realized + unrealizedPnl;

  return {
    generated_at: new Date().toISOString(),
    cash_balance: numberValue(cash),
    available_balance: numberValue(available),
    trading_balance: numberValue(trading),
    reserved_funds: numberValue(reservedFunds),
    market_value: numberValue(marketValue),
    unrealized_pnl: numberValue(unrealizedPnl),
    realized_pnl: numberValue(realized),
    total_pnl: numberValue(totalPnl),
    equity: numberValue(cash + trading + reservedFunds + unrealizedPnl),
    positions: valuedPositions,
  };
}