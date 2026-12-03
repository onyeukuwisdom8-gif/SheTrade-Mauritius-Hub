import React, { useEffect, useRef, useState } from 'react';
import { createChart, IChartApi, ISeriesApi, ColorType, CandlestickSeries, CandlestickData } from 'lightweight-charts';
import { useTheme } from '@/lib/theme-context';
import { Loader2, Database, Activity, Sparkles } from 'lucide-react';
import {
  forexEngine,
  normalizeSymbol,
  type Candle,
  type MarketControlSnapshot,
  type StreamConnectionState,
} from '@/lib/forex-engine';

interface Props {
  symbol: string;
}

function toChartCandles(candles: Candle[]): CandlestickData[] {
  return candles.map((candle) => ({
    time: Math.floor(candle.time / 1000) as CandlestickData['time'],
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  }));
}

const modeLabels: Record<MarketControlSnapshot['direction'], string> = {
  buy: 'Uptrend',
  sell: 'Downtrend',
  neutral: 'Stable',
  real: 'Dynamic',
  smart: 'Smart Trend',
};

const modeColors: Record<MarketControlSnapshot['direction'], string> = {
  buy: 'text-bull bg-bull/10 border-bull/20',
  sell: 'text-bear bg-bear/10 border-bear/20',
  neutral: 'text-gold-500 bg-gold-500/10 border-gold-500/20',
  real: 'text-blue-500 bg-blue-500/10 border-blue-500/20',
  smart: 'text-purple-500 bg-purple-500/10 border-purple-500/20',
};

export default function LiveChartWindow({ symbol }: Props) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const currentCandlesRef = useRef<Candle[]>([]);
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const priceDigits = normalizeSymbol(symbol).endsWith('JPY')
    ? 3
    : ['BTCUSD', 'ETHUSD', 'AAPL', 'TSLA'].includes(normalizeSymbol(symbol))
      ? 2
      : 5;

  const [currentPrice, setCurrentPrice] = useState<number | null>(null);
  const [control, setControl] = useState<MarketControlSnapshot>({
    symbol,
    direction: 'neutral',
    volatility: 1,
    tickIntervalMs: 1000,
    targetPrice: null,
    expiresAt: null,
  });
  const [connection, setConnection] = useState<StreamConnectionState>('idle');
  const [lastSync, setLastSync] = useState(Date.now());

  useEffect(() => {
    if (!chartContainerRef.current) return;

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: isDark ? '#94A3B8' : '#64748B',
      },
      grid: {
        vertLines: { color: isDark ? '#1E293B' : '#E2E8F0' },
        horzLines: { color: isDark ? '#1E293B' : '#E2E8F0' },
      },
      timeScale: { timeVisible: true, secondsVisible: false },
      crosshair: { mode: 1 },
    });

    chartRef.current = chart;
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#10B981',
      downColor: '#EF4444',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#EF4444',
    });
    seriesRef.current = series;

    if (currentCandlesRef.current.length) {
      series.setData(toChartCandles(currentCandlesRef.current));
    }

    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({
          width: chartContainerRef.current.clientWidth,
          height: chartContainerRef.current.clientHeight,
        });
      }
    };
    const observer = new ResizeObserver(handleResize);
    observer.observe(chartContainerRef.current);
    handleResize();

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [isDark]);

  // The engine owns the history. A stream snapshot replaces fallback history;
  // subsequent ticks update only the active candle for a smooth chart.
  useEffect(() => {
    currentCandlesRef.current = [];
    seriesRef.current?.setData([]);
    setCurrentPrice(forexEngine.getPrice(symbol)?.bid ?? null);

    const unsubscribe = forexEngine.subscribeCandles(symbol, (candles) => {
      const previous = currentCandlesRef.current;
      const chartCandles = toChartCandles(candles);
      currentCandlesRef.current = candles;
      if (!seriesRef.current || !chartCandles.length) return;

      const historyWasReplaced = !previous.length
        || previous.length !== candles.length
        || previous[0]?.time !== candles[0]?.time;
      if (historyWasReplaced) {
        seriesRef.current.setData(chartCandles);
      } else {
        seriesRef.current.update(chartCandles[chartCandles.length - 1]);
      }
      setCurrentPrice(candles[candles.length - 1].close);
      setLastSync(Date.now());
    });
    return unsubscribe;
  }, [symbol]);

  useEffect(() => forexEngine.subscribe(symbol, (tick) => {
    setCurrentPrice(tick.bid);
    setLastSync(Date.now());
  }), [symbol]);

  useEffect(() => forexEngine.subscribeControl(symbol, setControl), [symbol]);
  useEffect(() => forexEngine.subscribeConnection(setConnection), []);

  const isExpired = control.expiresAt ? Date.now() > control.expiresAt : false;
  const effectiveMode = isExpired ? 'neutral' : control.direction;
  const isConnected = connection === 'connected';
  const connectionLabel = isConnected ? 'Synced' : connection === 'fallback' ? 'Fallback' : 'Connecting';

  return (
    <div className="relative w-full h-full flex flex-col bg-surface">
      <div className="absolute top-4 left-4 z-10 flex flex-wrap items-center gap-3 pointer-events-none">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-3/80 backdrop-blur-sm border border-border shadow-sm">
          <span className="font-bold text-lg">{symbol}</span>
          <div className="h-4 w-px bg-border mx-1" />
          {currentPrice != null ? (
            <span className="font-mono text-lg">{currentPrice.toFixed(priceDigits)}</span>
          ) : (
            <span className="font-mono text-lg text-ink-faint">—</span>
          )}
        </div>

        <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border backdrop-blur-sm shadow-sm ${modeColors[effectiveMode]}`}>
          <Activity className="w-3.5 h-3.5" />
          <span className="text-xs font-bold uppercase tracking-wider">{modeLabels[effectiveMode]}</span>
        </div>

        {effectiveMode === 'smart' && control.targetPrice != null && (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3/80 backdrop-blur-sm border border-border shadow-sm">
            <Sparkles className="w-3.5 h-3.5 text-purple-500" />
            <span className="text-xs font-bold uppercase tracking-wider text-ink-soft">
              Target {control.targetPrice}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3/80 backdrop-blur-sm border border-border shadow-sm">
          <Database className={`w-3.5 h-3.5 ${isConnected ? 'text-gold-500' : 'text-ink-faint'}`} />
          <span className="text-xs font-medium text-ink-soft uppercase tracking-wider">{connectionLabel}</span>
          {isConnected && (
            <div key={lastSync} className="w-1.5 h-1.5 rounded-full bg-gold-500 animate-pulse ml-1" />
          )}
        </div>
      </div>

      {connection === 'connecting' && currentPrice == null && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-surface/50 backdrop-blur-sm">
          <Loader2 className="w-8 h-8 animate-spin text-gold-500" />
        </div>
      )}

      <div ref={chartContainerRef} className="flex-1 w-full h-full" />
    </div>
  );
}