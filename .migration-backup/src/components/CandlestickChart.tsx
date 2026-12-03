import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { type Candle, type Timeframe, formatPrice, forexEngine, generateCandles, updateCandles } from '@/lib/forex-engine';
import { useTheme } from '@/lib/theme-context';

interface Props {
  symbol: string;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1H', '4H', '1D'];

interface Viewport {
  offset: number;
  visibleCount: number;
}

export default function CandlestickChart({ symbol, timeframe, onTimeframeChange }: Props) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [viewport, setViewport] = useState<Viewport>({ offset: 0, visibleCount: 60 });
  const [crosshair, setCrosshair] = useState<{ x: number; y: number; candleIndex: number } | null>(null);
  const [size, setSize] = useState({ width: 800, height: 400 });
  const dragRef = useRef<{ startX: number; startOffset: number } | null>(null);
  const pinchRef = useRef<{ distance: number; startVisible: number } | null>(null);

  const colors = useMemo(
    () => ({
      bg: isDark ? '#0A0E17' : '#FFFFFF',
      grid: isDark ? '#1A2235' : '#E5E7EB',
      text: isDark ? '#FFFFFF' : '#1F2937',
      textDim: isDark ? '#6B7280' : '#9CA3AF',
      bull: '#16C784',
      bear: '#EA3943',
      crosshair: isDark ? '#D4AF37' : '#B8901F',
    }),
    [isDark],
  );

  useEffect(() => {
    setCandles(generateCandles(symbol, timeframe));
    setViewport({ offset: 0, visibleCount: 60 });
  }, [symbol, timeframe]);

  useEffect(() => {
    const unsub = forexEngine.subscribe(symbol, (tick) => {
      setCandles((prev) => updateCandles(prev, tick, timeframe));
    });
    return unsub;
  }, [symbol, timeframe]);

  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      setSize({ width: rect.width, height: rect.height });
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const visibleCandles = useMemo(() => {
    const total = candles.length;
    const endIdx = total - viewport.offset;
    const startIdx = Math.max(0, endIdx - viewport.visibleCount);
    return candles.slice(startIdx, endIdx);
  }, [candles, viewport]);

  const priceRange = useMemo(() => {
    if (visibleCandles.length === 0) return { min: 0, max: 1 };
    let min = Infinity;
    let max = -Infinity;
    for (const c of visibleCandles) {
      min = Math.min(min, c.low);
      max = Math.max(max, c.high);
    }
    const padding = (max - min) * 0.08;
    return { min: min - padding, max: max + padding };
  }, [visibleCandles]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = size.width;
    const H = size.height;
    const padding = { top: 10, right: 76, bottom: 50, left: 10 };
    const chartW = W - padding.left - padding.right;
    const chartH = H - padding.top - padding.bottom;

    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, W, H);

    if (visibleCandles.length === 0) return;

    const candleSpacing = chartW / viewport.visibleCount;
    const candleWidth = Math.max(2, candleSpacing * 0.65);
    const range = priceRange.max - priceRange.min || 1;
    const priceToY = (price: number) => padding.top + ((priceRange.max - price) / range) * chartH;
    const indexToX = (i: number) => padding.left + i * candleSpacing + candleSpacing / 2;

    // Horizontal grid + price labels
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.font = '11px JetBrains Mono, monospace';
    ctx.fillStyle = colors.textDim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const gridLines = 6;
    for (let i = 0; i <= gridLines; i++) {
      const y = padding.top + (chartH / gridLines) * i;
      const price = priceRange.max - (range / gridLines) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(W - padding.right, y);
      ctx.stroke();
      ctx.fillText(formatPrice(symbol, price), W - padding.right + 6, y);
    }

    // Vertical grid + time labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const timeStep = Math.max(1, Math.floor(viewport.visibleCount / 8));
    for (let i = 0; i < visibleCandles.length; i += timeStep) {
      const x = indexToX(i);
      const date = new Date(visibleCandles[i].time);
      const label = timeframe.includes('m')
        ? `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`
        : `${date.getMonth() + 1}/${date.getDate()}`;
      ctx.beginPath();
      ctx.moveTo(x, padding.top);
      ctx.lineTo(x, H - padding.bottom);
      ctx.stroke();
      ctx.fillStyle = colors.textDim;
      ctx.fillText(label, x, H - padding.bottom + 6);
    }

    // Volume bars
    const volMax = Math.max(...visibleCandles.map((c) => c.volume));
    const volH = chartH * 0.15;
    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      const x = indexToX(i);
      const barH = (c.volume / volMax) * volH;
      const isBull = c.close >= c.open;
      ctx.fillStyle = isBull ? 'rgba(22,199,132,0.12)' : 'rgba(234,57,67,0.12)';
      ctx.fillRect(x - candleWidth / 2, H - padding.bottom - barH, candleWidth, barH);
    }

    // Candles
    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      const x = indexToX(i);
      const isBull = c.close >= c.open;
      const color = isBull ? colors.bull : colors.bear;

      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, priceToY(c.high));
      ctx.lineTo(x, priceToY(c.low));
      ctx.stroke();

      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - candleWidth / 2, bodyTop, candleWidth, bodyH);
    }

    // Current price line + label
    if (visibleCandles.length > 0) {
      const last = visibleCandles[visibleCandles.length - 1];
      const y = priceToY(last.close);
      const isBull = last.close >= last.open;
      ctx.strokeStyle = isBull ? colors.bull : colors.bear;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(W - padding.right, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = isBull ? colors.bull : colors.bear;
      ctx.fillRect(W - padding.right, y - 9, padding.right, 18);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 11px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPrice(symbol, last.close), W - padding.right + 6, y);
    }

    // Crosshair + OHLC tooltip
    if (crosshair && crosshair.candleIndex >= 0 && crosshair.candleIndex < visibleCandles.length) {
      const cx = indexToX(crosshair.candleIndex);
      const cy = crosshair.y;

      ctx.strokeStyle = colors.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padding.top);
      ctx.lineTo(cx, H - padding.bottom);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(padding.left, cy);
      ctx.lineTo(W - padding.right, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      const crossPrice = priceRange.max - ((cy - padding.top) / chartH) * range;
      ctx.fillStyle = colors.crosshair;
      ctx.fillRect(W - padding.right, cy - 9, padding.right, 18);
      ctx.fillStyle = isDark ? '#0A0E17' : '#FFFFFF';
      ctx.font = 'bold 11px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPrice(symbol, crossPrice), W - padding.right + 6, cy);

      const c = visibleCandles[crosshair.candleIndex];
      const lines = [
        `O: ${formatPrice(symbol, c.open)}`,
        `H: ${formatPrice(symbol, c.high)}`,
        `L: ${formatPrice(symbol, c.low)}`,
        `C: ${formatPrice(symbol, c.close)}`,
        `V: ${c.volume.toLocaleString()}`,
      ];
      ctx.font = '11px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const tipW = 130;
      const tipH = lines.length * 16 + 12;
      const tipX = cx + 12 > W - tipW - padding.right ? cx - tipW - 12 : cx + 12;
      const tipY = padding.top + 8;
      ctx.fillStyle = isDark ? 'rgba(13,19,32,0.95)' : 'rgba(249,250,251,0.95)';
      ctx.strokeStyle = colors.crosshair;
      ctx.fillRect(tipX, tipY, tipW, tipH);
      ctx.strokeRect(tipX, tipY, tipW, tipH);
      ctx.fillStyle = colors.text;
      lines.forEach((line, idx) => ctx.fillText(line, tipX + 8, tipY + 8 + idx * 16));
    }
  }, [visibleCandles, viewport, priceRange, crosshair, size, colors, symbol, timeframe]);

  useEffect(() => {
    draw();
  }, [draw]);

  // ── Interaction ────────────────────────────────────────────────────

  const getPos = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e) {
      const t = e.touches[0] || e.changedTouches[0];
      return { x: t.clientX - rect.left, y: t.clientY - rect.top };
    }
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const { x, y } = getPos(e);
    const chartW = size.width - 10 - 76;
    const candleSpacing = chartW / viewport.visibleCount;
    const ci = Math.floor((x - 10) / candleSpacing);
    if (ci >= 0 && ci < visibleCandles.length && y > 10 && y < size.height - 50) {
      setCrosshair({ x, y, candleIndex: ci });
    } else {
      setCrosshair(null);
    }
    if (dragRef.current) {
      const dx = x - dragRef.current.startX;
      const candlesMoved = Math.round(dx / candleSpacing);
      const newOffset = Math.max(0, dragRef.current.startOffset + candlesMoved);
      const maxOffset = Math.max(0, candles.length - 10);
      setViewport((p) => ({ ...p, offset: Math.min(newOffset, maxOffset) }));
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const { x } = getPos(e);
    dragRef.current = { startX: x, startOffset: viewport.offset };
  };

  const handleMouseUp = () => { dragRef.current = null; };
  const handleMouseLeave = () => { setCrosshair(null); dragRef.current = null; };

  const handleWheel = (e: React.WheelEvent) => {
    setViewport((p) => ({
      ...p,
      visibleCount: Math.max(20, Math.min(200, Math.round(p.visibleCount * (e.deltaY > 0 ? 1.15 : 0.87)))),
    }));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      pinchRef.current = { distance: d, startVisible: viewport.visibleCount };
    } else if (e.touches.length === 1) {
      const { x } = getPos(e);
      dragRef.current = { startX: x, startOffset: viewport.offset };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const scale = pinchRef.current.distance / d;
      setViewport((p) => ({ ...p, visibleCount: Math.max(20, Math.min(200, Math.round(pinchRef.current!.startVisible * scale))) }));
    } else if (e.touches.length === 1 && dragRef.current) {
      const { x, y } = getPos(e);
      const chartW = size.width - 10 - 76;
      const candleSpacing = chartW / viewport.visibleCount;
      const dx = x - dragRef.current.startX;
      const candlesMoved = Math.round(dx / candleSpacing);
      const newOffset = Math.max(0, dragRef.current.startOffset + candlesMoved);
      const maxOffset = Math.max(0, candles.length - 10);
      setViewport((p) => ({ ...p, offset: Math.min(newOffset, maxOffset) }));
      const ci = Math.floor((x - 10) / candleSpacing);
      if (ci >= 0 && ci < visibleCandles.length && y > 10 && y < size.height - 50) {
        setCrosshair({ x, y, candleIndex: ci });
      }
    }
  };

  const handleTouchEnd = () => { pinchRef.current = null; dragRef.current = null; setCrosshair(null); };

  return (
    <div className="flex flex-col h-full" style={{ background: colors.bg }}>
      <div className="flex items-center justify-between px-3 py-2 border-b" style={{ borderColor: colors.grid }}>
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold" style={{ color: colors.text }}>{symbol}</span>
          {visibleCandles.length > 0 && (
            <span
              className="text-xs font-mono px-2 py-0.5 rounded"
              style={{
                color: visibleCandles[visibleCandles.length - 1].close >= visibleCandles[visibleCandles.length - 1].open ? colors.bull : colors.bear,
                background: (visibleCandles[visibleCandles.length - 1].close >= visibleCandles[visibleCandles.length - 1].open ? colors.bull : colors.bear) + '15',
              }}
            >
              {formatPrice(symbol, visibleCandles[visibleCandles.length - 1].close)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              onClick={() => onTimeframeChange(tf)}
              className="px-2.5 py-1 text-xs font-medium rounded transition-colors"
              style={{
                background: timeframe === tf ? (isDark ? '#D4AF37' : '#B8901F') : 'transparent',
                color: timeframe === tf ? (isDark ? '#0A0E17' : '#FFFFFF') : colors.textDim,
              }}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>

      <div ref={containerRef} className="flex-1 relative overflow-hidden" style={{ minHeight: 300 }}>
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full cursor-crosshair touch-none"
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseLeave}
          onWheel={handleWheel}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        />
      </div>
    </div>
  );
}
