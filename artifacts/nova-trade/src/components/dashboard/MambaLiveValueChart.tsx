import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { mambaApi } from "@/lib/mamba-api";
import type { MambaTradeRecord } from "@/lib/mamba-api";
import { formatMoney } from "@/lib/money";

/**
 * Live value chart for ONE selected robot trade (MAMBA ROBOT v2).
 *
 * Polls /quote for the trade's asset every 10s and draws the trade's live
 * value (stake + live result, computed from the quoted price against the
 * opening price: BUY gains when the price rises, SELL gains when it falls)
 * from points collected while this component is mounted.
 *
 * Honesty: if the quote has no price, no line is drawn — the panel says
 * "Live value unavailable" instead. Nothing here is a settled result; the
 * value is an estimate from the current quote only.
 */

const DARK = {
  panel2: "#101623",
  border: "#1C2436",
  text: "#F1F5F9",
  dim: "#8B98AD",
  green: "#16C784",
  gold: "#D4A843",
  red: "#F6465D",
};

interface Point {
  t: number;
  value: number;
}

function liveValue(trade: MambaTradeRecord, price: number): number {
  const open = trade.opening_price;
  if (!open) return trade.stake_amount;
  const move = trade.direction === "SELL" ? (open - price) / open : (price - open) / open;
  return trade.stake_amount * (1 + move);
}

export default function MambaLiveValueChart({ trade }: { trade: MambaTradeRecord }) {
  const [points, setPoints] = useState<Point[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [latestPrice, setLatestPrice] = useState<number | null>(null);
  const tradeIdRef = useRef(trade.id);

  useEffect(() => {
    tradeIdRef.current = trade.id;
    // Seed with the value the server reports for this trade right now.
    const seed = trade.stake_amount + (trade.reading_live && trade.live_result !== null ? trade.live_result : 0);
    setPoints([{ t: Date.now(), value: seed }]);
    setUnavailable(false);
    setLoading(true);
    let cancelled = false;

    const poll = async () => {
      try {
        // /quote normalises "EUR/USD" to EURUSD, so asset_symbol is passed as-is.
        const q = await mambaApi.getQuote(trade.asset_symbol);
        if (cancelled) return;
        if (q.price === null || q.price === undefined) {
          setUnavailable(true);
          setLatestPrice(null);
        } else {
          setUnavailable(false);
          setLatestPrice(q.price);
          const value = liveValue(trade, q.price);
          setPoints((prev) => [...prev.slice(-59), { t: Date.now(), value }]);
        }
      } catch {
        if (!cancelled) setUnavailable(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // Re-run only when a different trade is selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trade.id]);

  const latest = points.length ? points[points.length - 1].value : trade.stake_amount;
  const first = points.length ? points[0].value : trade.stake_amount;
  const liveResult = latest - trade.stake_amount;
  const up = latest >= first;

  const chart = (() => {
    if (points.length < 2) return null;
    const values = points.map((p) => p.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const pts = points
      .map((p, i) => `${(i / (points.length - 1)) * 100},${34 - ((p.value - min) / span) * 30}`)
      .join(" ");
    return { pts, up };
  })();

  return (
    <div className="rounded-2xl border p-5" style={{ borderColor: DARK.border, background: DARK.panel2 }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-black" style={{ color: DARK.text }}>
            Live value · {trade.asset_name} ({trade.asset_symbol})
          </h3>
          <p className="text-xs" style={{ color: DARK.dim }}>
            {trade.provider_trade_id} · {trade.direction === "SELL" ? "SELL" : "BUY"} · stake {formatMoney(trade.stake_amount)}
            {latestPrice !== null ? ` · quote ${latestPrice.toLocaleString("en-US", { maximumFractionDigits: 5 })}` : ""}
          </p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-black tabular-nums" style={{ color: DARK.text }}>{formatMoney(latest)}</p>
          <p className="text-sm font-bold tabular-nums" style={{ color: liveResult >= 0 ? DARK.green : DARK.red }}>
            {liveResult >= 0 ? "+" : ""}
            {formatMoney(liveResult)} live
          </p>
        </div>
      </div>

      {loading && points.length <= 1 ? (
        <p className="mt-4 flex items-center gap-2 text-sm" style={{ color: DARK.dim }}>
          <Loader2 className="h-4 w-4 animate-spin" /> Loading live quote…
        </p>
      ) : unavailable ? (
        <p className="mt-4 rounded-lg border p-4 text-sm font-bold" style={{ borderColor: "rgba(212,168,67,0.4)", background: "rgba(212,168,67,0.08)", color: DARK.gold }}>
          Live value unavailable — no live price is available for {trade.asset_symbol} right now.
        </p>
      ) : chart ? (
        <svg viewBox="0 0 100 36" className="mt-4 h-24 w-full" preserveAspectRatio="none" aria-label="Live value chart">
          <polyline points={chart.pts} fill="none" stroke={chart.up ? DARK.green : DARK.red} strokeWidth="1.5" />
        </svg>
      ) : (
        <p className="mt-4 text-sm" style={{ color: DARK.dim }}>
          Collecting live quotes… the line appears once a second quote arrives (every 10s).
        </p>
      )}

      <p className="mt-3 text-[11px] leading-5" style={{ color: DARK.dim }}>
        Live value is estimated from the current quote against the opening price ({formatMoney(trade.opening_price)}).
        It is not a settled result — the trade settles only at its close, and only once a target is set does it read live.
      </p>
    </div>
  );
}
