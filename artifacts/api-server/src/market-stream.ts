import crypto from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { logger } from "./lib/logger";
import { observeMarketSocket } from "./lib/market-stream-telemetry";

export type MarketDirection = "buy" | "sell" | "neutral" | "real" | "smart";

export interface MarketControl {
  symbol: string;
  direction: MarketDirection;
  volatility: number;
  tickIntervalMs: number;
  targetPrice: number | null;
  updatedAt: string;
  userId?: string;
  durationMinutes?: number | null;
  expiresAt?: string | null;
}

interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface ClientState {
  socket: WebSocket;
  symbols: Set<string>;
  userId: string | null;
}

interface SymbolState {
  price: number;
  candles: Candle[];
  directionalMomentum: number;
  controlUpdatedAt: string | null;
  smartTickIndex: number;
}

const BASE_PRICES: Record<string, number> = {
  EURUSD: 1.0842,
  GBPUSD: 1.2718,
  USDJPY: 147.42,
  BTCUSD: 64280,
  ETHUSD: 3185,
  AAPL: 228.4,
  TSLA: 247.7,
};

const CANDLE_SECONDS = 5;
const tickets = new Map<string, { userId: string; expiresAt: number }>();
const clients = new Set<ClientState>();
const symbolStates = new Map<string, SymbolState>();
const controls = new Map<string, MarketControl>();
const userControls = new Map<string, MarketControl>();
const lastTickAt = new Map<string, number>();
let streamTimer: NodeJS.Timeout | null = null;
const streamStateKey = (symbol: string, userId?: string | null) => `${userId ?? "public"}:${symbol}`;

const normalRandom = () => {
  const u = Math.max(Math.random(), Number.EPSILON);
  const v = Math.max(Math.random(), Number.EPSILON);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

const precisionFor = (symbol: string) => symbol.endsWith("JPY") ? 3 : symbol.includes("USD") && !["BTCUSD", "ETHUSD"].includes(symbol) ? 5 : 2;
const roundPrice = (symbol: string, value: number) => Number(value.toFixed(precisionFor(symbol)));

function makeHistory(symbol: string): SymbolState {
  const now = Math.floor(Date.now() / 1000 / CANDLE_SECONDS) * CANDLE_SECONDS;
  const base = BASE_PRICES[symbol] ?? 100;
  let price = base * (0.985 + Math.random() * 0.03);
  const candles: Candle[] = [];
  for (let index = 120; index > 0; index -= 1) {
    const open = price;
    const returnPct = -0.5 * 0.0012 ** 2 + 0.0012 * normalRandom();
    const close = Math.max(open * 0.2, open * Math.exp(returnPct));
    const wick = Math.max(Math.abs(close - open) * (0.25 + Math.random()), open * 0.00018);
    candles.push({
      time: now - index * CANDLE_SECONDS,
      open: roundPrice(symbol, open),
      high: roundPrice(symbol, Math.max(open, close) + wick * (0.3 + Math.random())),
      low: roundPrice(symbol, Math.max(open * 0.05, Math.min(open, close) - wick * (0.3 + Math.random()))),
      close: roundPrice(symbol, close),
      volume: Math.round(80 + Math.random() * 920),
    });
    price = close;
  }
  return { price, candles, directionalMomentum: 0, controlUpdatedAt: null, smartTickIndex: 0 };
}

function normalizeMarketSymbol(symbol: string) {
  const normalized = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!normalized) throw new Error("A market symbol is required.");
  return normalized;
}

function getSymbolState(symbol: string, userId?: string | null) {
  const normalized = normalizeMarketSymbol(symbol);
  const scopedUserId = hasActiveUserControl(normalized, userId) ? userId : null;
  const key = streamStateKey(normalized, scopedUserId);
  let state = symbolStates.get(key);
  if (!state) {
    state = makeHistory(normalized);
    symbolStates.set(key, state);
  }
  return state;
}

/** Returns the authoritative price used by the synthetic stream for a scope. */
export function getCurrentMarketPrice(symbol: string, userId?: string | null) {
  const normalized = normalizeMarketSymbol(symbol);
  return roundPrice(normalized, getSymbolState(normalized, userId).price);
}

/**
 * Recent price range for a symbol from the stream's retained candle history
 * (~10 minutes: 120 x 5s candles). Used by MAMBA ROBOT v2 to score an asset
 * by its position in its recent range.
 *
 * HONESTY: this range comes from the platform's internal market stream (a
 * simulated feed — see MAMBA_V2_NOTES.md). It is the only price history the
 * platform has, so a v2 score is only ever computed from it, and only for
 * symbols the stream genuinely tracks. Returns null when the symbol has no
 * state yet (no price has ever been read for it).
 */
export function getSymbolPriceRange(symbol: string) {
  const normalized = normalizeMarketSymbol(symbol);
  const state = symbolStates.get(streamStateKey(normalized, null));
  if (!state || state.candles.length === 0) return null;
  let high = -Infinity;
  let low = Infinity;
  for (const candle of state.candles) {
    if (candle.high > high) high = candle.high;
    if (candle.low < low) low = candle.low;
  }
  return {
    symbol: normalized,
    price: roundPrice(normalized, state.price),
    high: roundPrice(normalized, high),
    low: roundPrice(normalized, low),
    candles: state.candles.length,
    asOf: new Date().toISOString(),
  };
}

/** Returns the server-authoritative executable quote for a scoped market. */
export function getCurrentMarketQuote(symbol: string, userId?: string | null) {
  const normalized = normalizeMarketSymbol(symbol);
  const bid = getCurrentMarketPrice(normalized, userId);
  const precision = precisionFor(normalized);
  const minimumSpread = 10 ** -precision;
  const spread = Math.max(minimumSpread, bid * 0.00005);
  return {
    symbol: normalized,
    bid,
    ask: roundPrice(normalized, bid + spread),
    timestamp: Date.now(),
  };
}

export function issueMarketTicket(userId?: string | null) {
  const ticket = crypto.randomUUID();
  tickets.set(ticket, { userId: userId?.trim() || "", expiresAt: Date.now() + 30_000 });
  return ticket;
}

const controlKey = (symbol: string, userId: string) => `${userId}:${symbol}`;

function hasActiveUserControl(symbol: string, userId?: string | null) {
  if (!userId) return false;
  const key = controlKey(normalizeMarketSymbol(symbol), userId);
  const control = userControls.get(key);
  if (!control) return false;
  if (!control.expiresAt || Date.parse(control.expiresAt) > Date.now()) return true;
  userControls.delete(key);
  return false;
}

export function getMarketControl(symbol: string, userId?: string | null): MarketControl {
  const normalized = normalizeMarketSymbol(symbol);
  const userControl = userId ? userControls.get(controlKey(normalized, userId)) : undefined;
  if (userControl) {
    if (!userControl.expiresAt || Date.parse(userControl.expiresAt) > Date.now()) return userControl;
    userControls.delete(controlKey(normalized, userId!));
  }
  const globalControl = controls.get(normalized);
  if (globalControl) {
    if (!globalControl.expiresAt || Date.parse(globalControl.expiresAt) > Date.now()) return globalControl;
    controls.delete(normalized);
  }
  return {
    symbol: normalized,
    direction: "neutral",
    volatility: 1,
    tickIntervalMs: 600,
    updatedAt: new Date().toISOString(),
    targetPrice: null,
    expiresAt: null,
  };
}

type SmartTrendPersistence = (control: MarketControl) => void | Promise<void>;
let smartTrendPersistence: SmartTrendPersistence | null = null;

export function setSmartTrendPersistence(handler: SmartTrendPersistence | null) {
  smartTrendPersistence = handler;
}

export function setMarketControl(input: {
  symbol: string;
  direction: MarketDirection;
  volatility?: number;
  tickIntervalMs?: number;
  userId?: string | null;
  targetPrice?: number | null;
  durationMinutes?: number | null;
  expiresAt?: string | Date | null;
}) {
  if (!["buy", "sell", "neutral", "real", "smart"].includes(input.direction)) {
    throw new Error("Invalid market direction.");
  }
  const symbol = normalizeMarketSymbol(input.symbol);
  const normalizedUserId = input.userId?.trim() || undefined;
  const targetPrice = input.targetPrice == null ? null : Number(input.targetPrice);
  if (input.direction === "smart" && (targetPrice == null || !Number.isFinite(targetPrice) || targetPrice <= 0)) {
    throw new Error("Smart Trend requires a finite positive target price.");
  }
  if (targetPrice != null && (!Number.isFinite(targetPrice) || targetPrice <= 0)) {
    throw new Error("Target price must be finite and positive.");
  }
  const requestedExpiry = input.expiresAt == null
    ? undefined
    : input.expiresAt instanceof Date ? input.expiresAt : new Date(input.expiresAt);
  const expiresAt = input.durationMinutes != null && Number.isFinite(Number(input.durationMinutes))
    ? new Date(Date.now() + Number(input.durationMinutes) * 60_000)
    : requestedExpiry;
  const control: MarketControl = {
    symbol,
    direction: input.direction,
    volatility: Math.min(3, Math.max(0.25, Number(input.volatility ?? 1))),
    tickIntervalMs: Math.min(2000, Math.max(250, Number(input.tickIntervalMs ?? 600))),
    targetPrice,
    updatedAt: new Date().toISOString(),
    ...(normalizedUserId ? { userId: normalizedUserId } : {}),
    durationMinutes: input.durationMinutes == null ? null : Number(input.durationMinutes),
    expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt.toISOString() : null,
  };
  if (normalizedUserId) userControls.set(controlKey(symbol, normalizedUserId), control);
  else controls.set(symbol, control);
  broadcast(
    symbol,
    (client: ClientState) => ({ type: "control", control: getMarketControl(symbol, client.userId) }),
    normalizedUserId,
  );
  return control;
}

function broadcast(symbol: string, payload: unknown | ((client: ClientState) => unknown), userId?: string | null) {
  for (const client of clients) {
    if (client.symbols.has(symbol) && (!userId || client.userId === userId) && client.socket.readyState === WebSocket.OPEN) {
      client.socket.send(JSON.stringify(typeof payload === "function" ? payload(client) : payload));
    }
  }
}

function completeSmartTrend(control: MarketControl) {
  const realControl = setMarketControl({
    symbol: control.symbol,
    direction: "real",
    volatility: control.volatility,
    tickIntervalMs: control.tickIntervalMs,
    userId: control.userId,
    durationMinutes: null,
    expiresAt: null,
    targetPrice: null,
  });
  if (smartTrendPersistence) {
    void Promise.resolve(smartTrendPersistence(realControl)).catch((error) => {
      logger.error({ err: error, symbol: realControl.symbol, userId: realControl.userId }, "Unable to persist completed smart trend");
    });
  }
  return realControl;
}

function advanceSymbol(userId: string | null, symbol: string, state: SymbolState) {
  let control = getMarketControl(symbol, userId);
  if (state.controlUpdatedAt !== control.updatedAt) {
    state.controlUpdatedAt = control.updatedAt;
    state.smartTickIndex = 0;
  }
  const directionSign = control.direction === "buy" ? 1 : control.direction === "sell" ? -1 : 0;
  const targetMomentum = directionSign * (control.direction === "real" ? 0.15 : 1);
  state.directionalMomentum += (targetMomentum - state.directionalMomentum) * 0.22;
  const sigma = 0.00035 * control.volatility * (control.direction === "real" ? 2.25 : 1);
  const previous = state.price;
  let next: number;
  if (control.direction === "smart") {
    const target = Number(control.targetPrice);
    const targetSign = target > previous ? 1 : target < previous ? -1 : 0;
    if (!targetSign || !Number.isFinite(target) || target <= 0) {
      next = target > 0 && Number.isFinite(target) ? target : previous;
      if (target === previous && target > 0) control = completeSmartTrend(control);
    } else {
      // Every five-tick Smart cycle contains three target-facing moves and two
      // pullbacks. This guarantees the configured 60/40 ratio while retaining
      // a visible market-like zig-zag and net progress toward the target.
      const smartPattern = [1, -1, 1, -1, 1] as const;
      const moveSign = smartPattern[state.smartTickIndex % smartPattern.length] * targetSign;
      state.smartTickIndex += 1;
      state.directionalMomentum += (targetSign - state.directionalMomentum) * 0.22;
      const transitionScale = 0.35 + 0.65 * Math.min(1, Math.abs(state.directionalMomentum));
      const returnMagnitude = (0.00022 + Math.random() * 0.00038) * control.volatility * transitionScale;
      const candidate = previous * Math.exp(moveSign * returnMagnitude);
      next = moveSign === targetSign
        ? (targetSign > 0 ? Math.min(candidate, target) : Math.max(candidate, target))
        : Math.max(previous * 0.1, candidate);
      if (next === target) control = completeSmartTrend(control);
    }
  } else {
    const trend = state.directionalMomentum * 0.0005;
    const pullback = directionSign !== 0 && Math.random() < 0.24 ? -directionSign * (0.00008 + Math.random() * 0.00016) : 0;
    const shockSign = directionSign !== 0 && Math.random() < 0.72 ? directionSign : (Math.random() < 0.5 ? -1 : 1);
    const suddenMove = Math.random() < (control.direction === "real" ? 0.025 : 0.006)
      ? shockSign * (0.0012 + Math.random() * 0.0038) * control.volatility
      : 0;
    const returnPct = trend + pullback + suddenMove - 0.5 * sigma * sigma + sigma * normalRandom();
    next = Math.max(previous * 0.1, previous * Math.exp(returnPct));
  }
  state.price = next;

  const now = Math.floor(Date.now() / 1000);
  const candleTime = Math.floor(now / CANDLE_SECONDS) * CANDLE_SECONDS;
  let candle = state.candles[state.candles.length - 1];
  if (!candle || candle.time !== candleTime) {
    candle = {
      time: candleTime, open: roundPrice(symbol, previous), high: roundPrice(symbol, Math.max(previous, next)),
      low: roundPrice(symbol, Math.min(previous, next)), close: roundPrice(symbol, next),
      volume: Math.round(20 + Math.random() * 120),
    };
    state.candles.push(candle);
    if (state.candles.length > 240) state.candles.shift();
  } else {
    const wickScale = previous * sigma * (0.08 + Math.random() * 0.35);
    candle.high = roundPrice(symbol, Math.max(candle.high, next + wickScale * Math.random()));
    candle.low = roundPrice(symbol, Math.min(candle.low, Math.max(next * 0.05, next - wickScale * Math.random())));
    candle.close = roundPrice(symbol, next);
    candle.volume += Math.round(10 + Math.random() * 80);
  }
  broadcast(symbol, {
    type: "tick", symbol, candle, price: roundPrice(symbol, next),
    control,
  }, userId);
}

function ensureStreamTimer() {
  if (streamTimer) return;
  streamTimer = setInterval(() => {
    const now = Date.now();
    const activeStreams = new Map<string, { userId: string | null; symbol: string }>();
    for (const client of clients) {
      for (const symbol of client.symbols) {
        const scopedUserId = hasActiveUserControl(symbol, client.userId) ? client.userId : null;
        const key = streamStateKey(symbol, scopedUserId);
        activeStreams.set(key, { userId: scopedUserId, symbol });
      }
    }
    // Persisted controls remain authoritative even when nobody currently has
    // that chart open. This keeps admin prices, settlement quotes, and the next
    // connecting client on one continuously advancing server-side timeline.
    for (const control of controls.values()) {
      if (control.expiresAt && Date.parse(control.expiresAt) <= now) continue;
      activeStreams.set(streamStateKey(control.symbol, null), { userId: null, symbol: control.symbol });
    }
    for (const control of userControls.values()) {
      if (!control.userId || (control.expiresAt && Date.parse(control.expiresAt) <= now)) continue;
      activeStreams.set(streamStateKey(control.symbol, control.userId), { userId: control.userId, symbol: control.symbol });
    }
    for (const [key, stream] of activeStreams) {
      const control = getMarketControl(stream.symbol, stream.userId);
      if (now - (lastTickAt.get(key) ?? 0) < control.tickIntervalMs) continue;
      lastTickAt.set(key, now);
      advanceSymbol(stream.userId, stream.symbol, getSymbolState(stream.symbol, stream.userId));
    }
  }, 100);
}

export function attachMarketStream(server: Server) {
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== "/api/market-stream") return;
    const handshakeStartedAt = performance.now();
    const ticket = tickets.get(url.searchParams.get("ticket") ?? "");
    if (!ticket || ticket.expiresAt < Date.now()) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    tickets.delete(url.searchParams.get("ticket") ?? "");
    wss.handleUpgrade(request, socket, head, (ws) => {
      observeMarketSocket(ws, logger, handshakeStartedAt);
      wss.emit("connection", ws, request, ticket.userId || null);
    });
  });

  wss.on("connection", (socket: WebSocket, _request: IncomingMessage, userId: string | null) => {
    const client: ClientState = { socket, symbols: new Set(), userId };
    clients.add(client);
    socket.on("message", (raw: RawData) => {
      try {
        const message = JSON.parse(String(raw)) as { type?: string; symbol?: string; symbols?: string[] };
        if (message.type !== "subscribe") return;
        const requestedSymbols = Array.isArray(message.symbols) && message.symbols.length
          ? message.symbols : message.symbol ? [message.symbol] : [];
        const normalizedSymbols = [...new Set(requestedSymbols.map(normalizeMarketSymbol))].slice(0, 250);
        client.symbols = new Set(normalizedSymbols);
        for (const symbol of normalizedSymbols) {
          const state = getSymbolState(symbol, client.userId);
          socket.send(JSON.stringify({
            type: "snapshot", symbol, candles: state.candles,
            price: roundPrice(symbol, state.price), control: getMarketControl(symbol, client.userId),
          }));
        }
      } catch {
        socket.send(JSON.stringify({ type: "error", message: "Invalid stream request." }));
      }
    });
    socket.on("close", () => clients.delete(client));
  });
  ensureStreamTimer();
  logger.info("Synthetic market WebSocket attached at /api/market-stream");
}