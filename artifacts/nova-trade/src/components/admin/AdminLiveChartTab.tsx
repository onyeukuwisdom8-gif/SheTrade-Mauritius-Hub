import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Loader2, TrendingUp, TrendingDown, Minus, Play, Sparkles } from 'lucide-react';
import { INSTRUMENTS, loadInstrumentsFromDB, onInstrumentsChanged, type Instrument } from '@/lib/forex-engine';
import type { ToastType } from '@/components/Toast';
import type { AdminRpc } from '@/lib/admin-rpc';

type DurationUnit = 'minutes' | 'hours' | 'days';
type Direction = 'buy' | 'sell' | 'neutral' | 'real' | 'smart';
type DirtyField = 'direction' | 'volatility' | 'interval' | 'duration' | 'targetPrice';
type ControlRecord = Record<string, unknown>;

interface Props {
  notify: (type: ToastType, message: string) => void;
  rpc: AdminRpc;
}

export default function AdminLiveChartTab({ notify, rpc }: Props) {
  const [instruments, setInstruments] = useState<Instrument[]>(INSTRUMENTS);
  const [selectedSymbol, setSelectedSymbol] = useState('EUR/USD');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [direction, setDirection] = useState<Direction>('neutral');
  const [volatility, setVolatility] = useState<number>(1);
  const [tickInterval, setTickInterval] = useState<number>(1000);

  const [customers, setCustomers] = useState<{ id: string; email: string; full_name?: string }[]>([]);
  const [selectedUser, setSelectedUser] = useState<string>('all');
  const [durationValue, setDurationValue] = useState<number>(60);
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('minutes');
  const [targetPrice, setTargetPrice] = useState<number | ''>('');
  const [currentPrice, setCurrentPrice] = useState<number | null>(null);
  const [dirtyFields, setDirtyFields] = useState<Set<DirtyField>>(new Set());

  const mountedRef = useRef(true);
  const savingRef = useRef(false);
  const dirtyFieldsRef = useRef<Set<DirtyField>>(new Set());
  const activeFieldRef = useRef<DirtyField | null>(null);
  const requestSequenceRef = useRef(0);
  const notifyRef = useRef(notify);

  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);

  const markDirty = (field: DirtyField) => {
    const next = new Set(dirtyFieldsRef.current);
    next.add(field);
    dirtyFieldsRef.current = next;
    setDirtyFields(next);
  };

  const clearDirty = () => {
    dirtyFieldsRef.current = new Set();
    setDirtyFields(new Set());
  };

  const setActiveField = (field: DirtyField | null) => {
    activeFieldRef.current = field;
  };

  const contextKey = `${selectedSymbol}:${selectedUser}`;
  const readNumber = (record: ControlRecord, ...keys: string[]): number | null => {
    for (const key of keys) {
      const value = record[key];
      if (value !== null && value !== undefined && value !== '') {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
    return null;
  };

  const extractControl = (value: unknown): ControlRecord | null => {
    const record = Array.isArray(value) ? value[0] : value;
    if (!record || typeof record !== 'object') return null;
    const candidate = record as ControlRecord;
    const nested = candidate.data;
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) return nested as ControlRecord;
    return candidate;
  };

  const applyControl = useCallback((ctl: ControlRecord, overwriteForm = false, saveFallback?: {
    direction: Direction;
    volatility: number;
    tickInterval: number;
    durationValue: number;
    durationUnit: DurationUnit;
    targetPrice: number | '';
  }) => {
    const livePrice = readNumber(ctl, 'currentPrice', 'current_price', 'liveCurrentPrice', 'live_current_price');
    if (livePrice !== null) setCurrentPrice(livePrice);

    const canOverwrite = (field: DirtyField) =>
      overwriteForm || (!savingRef.current && !dirtyFieldsRef.current.has(field) && activeFieldRef.current !== field);
    const controlDirection = ctl.direction;
    if (canOverwrite('direction') && (controlDirection === 'buy' || controlDirection === 'sell' || controlDirection === 'neutral' || controlDirection === 'real' || controlDirection === 'smart')) {
      setDirection(controlDirection);
    }
    const canonicalVolatility = readNumber(ctl, 'volatility');
    if (canOverwrite('volatility') && canonicalVolatility !== null) setVolatility(canonicalVolatility);
    const canonicalInterval = readNumber(ctl, 'tickIntervalMs', 'tick_interval_ms', 'tickInterval');
    if (canOverwrite('interval') && canonicalInterval !== null) setTickInterval(canonicalInterval);
    const canonicalDuration = readNumber(ctl, 'durationMinutes', 'duration_minutes');
    if (canOverwrite('duration') && canonicalDuration !== null) {
      setDurationValue(canonicalDuration);
      setDurationUnit('minutes');
    }
    const canonicalTarget = readNumber(ctl, 'targetPrice', 'target_price');
    const hasCanonicalTarget = Object.prototype.hasOwnProperty.call(ctl, 'targetPrice')
      || Object.prototype.hasOwnProperty.call(ctl, 'target_price');
    if (canOverwrite('targetPrice') && hasCanonicalTarget) setTargetPrice(canonicalTarget ?? '');

    if (overwriteForm && saveFallback) {
      if (canonicalVolatility === null) setVolatility(saveFallback.volatility);
      if (canonicalInterval === null) setTickInterval(saveFallback.tickInterval);
      if (canonicalDuration === null) {
        setDurationValue(saveFallback.durationValue);
        setDurationUnit(saveFallback.durationUnit);
      }
      if (canonicalTarget === null) setTargetPrice(saveFallback.targetPrice);
      if (!controlDirection) setDirection(saveFallback.direction);
    }
  }, []);

  const loadControl = useCallback(async () => {
    const requestId = ++requestSequenceRef.current;
    try {
      const { data, error } = await rpc('admin_get_market_control', {
        p_symbol: selectedSymbol,
        p_user_id: selectedUser === 'all' ? null : selectedUser,
      });
      if (!mountedRef.current || requestId !== requestSequenceRef.current) return;
      if (error) {
        notifyRef.current('error', 'Failed to load market control settings');
        console.error(error);
        return;
      }
      const ctl = extractControl(data);
      if (ctl) applyControl(ctl);
    } catch (err) {
      if (mountedRef.current && requestId === requestSequenceRef.current) {
        notifyRef.current('error', 'Error loading market control');
      }
    } finally {
      if (mountedRef.current && requestId === requestSequenceRef.current) setLoading(false);
    }
  }, [applyControl, rpc, selectedSymbol, selectedUser]);

  useEffect(() => {
    loadInstrumentsFromDB();
    const unsub = onInstrumentsChanged((updated) => setInstruments(updated));
    return unsub;
  }, []);

  useEffect(() => {
    rpc('admin_get_customers').then(res => {
      if (Array.isArray(res.data)) {
        setCustomers(res.data as { id: string; email: string; full_name?: string }[]);
      }
    });
  }, [rpc]);

  useEffect(() => {
    clearDirty();
    activeFieldRef.current = null;
    setCurrentPrice(null);
    setLoading(true);
    void loadControl();
  }, [loadControl, selectedSymbol, selectedUser]);

  useEffect(() => {
    const refreshOnFocus = () => { void loadControl(); };
    window.addEventListener('focus', refreshOnFocus);
    const intervalId = window.setInterval(refreshOnFocus, 1_000);
    return () => {
      window.removeEventListener('focus', refreshOnFocus);
      window.clearInterval(intervalId);
    };
  }, [loadControl]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSequenceRef.current += 1;
    };
  }, []);

  const saveControl = async (nextDirection = direction) => {
    const numericDuration = Number(durationValue);
    const numericTarget = targetPrice === '' ? null : Number(targetPrice);
    if (!Number.isFinite(numericDuration) || numericDuration <= 0) {
      notifyRef.current('error', 'Duration must be greater than 0');
      return;
    }
    if (nextDirection === 'smart' && (numericTarget == null || !Number.isFinite(numericTarget) || numericTarget <= 0)) {
      notifyRef.current('error', 'Smart Trend requires a target price greater than 0');
      return;
    }

    const snapshot: {
      direction: Direction;
      volatility: number;
      tickInterval: number;
      durationValue: number;
      durationUnit: DurationUnit;
      targetPrice: number | '';
    } = {
      direction: nextDirection,
      volatility,
      tickInterval,
      durationValue: numericDuration,
      durationUnit,
      targetPrice: numericTarget ?? '',
    };
    const savingContext = contextKey;
    requestSequenceRef.current += 1;
    savingRef.current = true;
    setSaving(true);
    try {
      const p_duration_minutes = durationUnit === 'days' ? numericDuration * 1440 : durationUnit === 'hours' ? numericDuration * 60 : numericDuration;
      const { data, error } = await rpc('admin_set_market_control', {
        p_user_id: selectedUser === 'all' ? null : selectedUser,
        p_duration_minutes,
        p_symbol: selectedSymbol,
        p_direction: nextDirection,
        p_volatility: volatility,
        p_tick_interval_ms: tickInterval,
        p_target_price: nextDirection === 'smart' ? numericTarget : null,
      });

      if (error) {
        notifyRef.current('error', error.message || 'Failed to save market control settings');
      } else {
        const canonical = extractControl(data);
        if (savingContext === `${selectedSymbol}:${selectedUser}`) {
          applyControl(canonical ?? {}, true, snapshot);
          clearDirty();
        }
        notifyRef.current('success', `Live chart settings for ${selectedSymbol} saved successfully.`);
      }
    } catch (err: any) {
      notifyRef.current('error', err.message || 'Error saving market control');
    } finally {
      // Invalidate any polling request that started while this save was in flight.
      requestSequenceRef.current += 1;
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveControl();
  };

  const triggerDirection = (nextDirection: Direction) => {
    if (savingRef.current) return;
    setDirection(nextDirection);
    markDirty('direction');
    void saveControl(nextDirection);
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Activity className="w-6 h-6 text-gold-500" />
            Forex Live Chart Control
          </h1>
          <p className="text-ink-soft text-sm mt-1">
            Control the saved behavior configuration for synthetic data chart streams.
          </p>
        </div>
        <div
          aria-live="polite"
          aria-label={`Authoritative current price for ${selectedSymbol}`}
          data-testid="card-current-price"
          className="rounded-xl border border-gold-500/40 bg-gold-500/10 px-5 py-3 min-w-[11rem]"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">Live current price</p>
          <p data-testid="text-current-price" className="text-2xl font-mono font-bold text-gold-500 mt-1">
            {currentPrice === null ? '—' : currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 8 })}
          </p>
          <p className="text-xs text-ink-soft/70 mt-1">{selectedSymbol} · authoritative feed</p>
        </div>
      </div>

      <div className="bg-surface-2 border border-border rounded-xl p-6 shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <div>
            <label htmlFor="live-chart-symbol" className="text-sm font-bold block mb-2">Target Asset</label>
            <select
              id="live-chart-symbol"
              data-testid="select-target-asset"
              value={selectedSymbol}
              disabled={saving}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              className="w-full bg-surface border border-border text-ink rounded-lg p-2.5 outline-none focus:border-gold-500 transition-colors disabled:opacity-60"
            >
              {instruments.map(inst => (
                <option key={inst.symbol} value={inst.symbol}>{inst.symbol} - {inst.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="live-chart-user" className="text-sm font-bold block mb-2">Target User</label>
            <select
              id="live-chart-user"
              data-testid="select-target-user"
              value={selectedUser}
              disabled={saving}
              onChange={(e) => setSelectedUser(e.target.value)}
              className="w-full bg-surface border border-border text-ink rounded-lg p-2.5 outline-none focus:border-gold-500 transition-colors disabled:opacity-60"
            >
              <option value="all">All Users (Global)</option>
              {customers.map(c => (
                <option key={c.id} value={c.id}>{c.email} {c.full_name ? `(${c.full_name})` : ''}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12" role="status" aria-label="Loading market control">
            <Loader2 className="w-8 h-8 animate-spin text-gold-500" />
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-8 animate-in fade-in">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <button
                type="button"
                data-testid="button-direction-buy"
                aria-pressed={direction === 'buy'}
                disabled={saving}
                className={`text-left rounded-xl p-4 border-2 transition-all disabled:opacity-60 ${
                  direction === 'buy' ? 'border-bull bg-bull/5' : 'border-border bg-surface hover:border-border-soft'
                }`}
                onClick={() => triggerDirection('buy')}
              >
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-bull">Uptrend</h3>
                  <TrendingUp className="w-5 h-5 text-bull" />
                </div>
                <p className="text-xs text-ink-soft">Force every chart movement upward for the selected user.</p>
              </button>

              <button
                type="button"
                data-testid="button-direction-neutral"
                aria-pressed={direction === 'neutral'}
                disabled={saving}
                className={`text-left rounded-xl p-4 border-2 transition-all disabled:opacity-60 ${
                  direction === 'neutral' ? 'border-gold-500 bg-gold-500/5' : 'border-border bg-surface hover:border-border-soft'
                }`}
                onClick={() => triggerDirection('neutral')}
              >
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-gold-500">Neutral</h3>
                  <Minus className="w-5 h-5 text-gold-500" />
                </div>
                <p className="text-xs text-ink-soft">Keep movement tightly bounded around the asset's base price.</p>
              </button>

              <button
                type="button"
                data-testid="button-direction-sell"
                aria-pressed={direction === 'sell'}
                disabled={saving}
                className={`text-left rounded-xl p-4 border-2 transition-all disabled:opacity-60 ${
                  direction === 'sell' ? 'border-bear bg-bear/5' : 'border-border bg-surface hover:border-border-soft'
                }`}
                onClick={() => triggerDirection('sell')}
              >
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-bear">Downtrend</h3>
                  <TrendingDown className="w-5 h-5 text-bear" />
                </div>
                <p className="text-xs text-ink-soft">Force every chart movement downward for the selected user.</p>
              </button>

              <button
                type="button"
                data-testid="button-direction-real"
                aria-pressed={direction === 'real'}
                disabled={saving}
                className={`text-left rounded-xl p-4 border-2 transition-all disabled:opacity-60 ${
                  direction === 'real' ? 'border-blue-500 bg-blue-500/5' : 'border-border bg-surface hover:border-border-soft'
                }`}
                onClick={() => triggerDirection('real')}
              >
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-blue-500">Real Movement</h3>
                  <Play className="w-5 h-5 text-blue-500" />
                </div>
                <p className="text-xs text-ink-soft">Use unrestricted simulated market movement without directional control.</p>
              </button>

              <button
                type="button"
                data-testid="button-direction-smart"
                aria-pressed={direction === 'smart'}
                disabled={saving}
                className={`text-left rounded-xl p-4 border-2 transition-all disabled:opacity-60 ${
                  direction === 'smart' ? 'border-purple-500 bg-purple-500/5' : 'border-border bg-surface hover:border-border-soft'
                }`}
                onClick={() => triggerDirection('smart')}
              >
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-purple-500">Smart Trend</h3>
                  <Sparkles className="w-5 h-5 text-purple-500" />
                </div>
                <p className="text-xs text-ink-soft">Adapt movement toward the target price while preserving market-like variation.</p>
              </button>
            </div>

            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label htmlFor="live-chart-duration" className="text-sm font-bold block mb-2">Duration</label>
                  <div className="flex gap-2">
                    <input
                      id="live-chart-duration"
                      data-testid="input-duration"
                      type="number"
                      min="1"
                      value={durationValue}
                      disabled={saving}
                      onFocus={() => setActiveField('duration')}
                      onBlur={() => setActiveField(null)}
                      onChange={(e) => {
                        setDurationValue(parseInt(e.target.value, 10) || 0);
                        markDirty('duration');
                      }}
                      className="w-24 bg-surface border border-border text-ink rounded-lg p-2.5 outline-none focus:border-gold-500 disabled:opacity-60"
                    />
                    <select
                      id="live-chart-duration-unit"
                      data-testid="select-duration-unit"
                      value={durationUnit}
                      disabled={saving}
                      onFocus={() => setActiveField('duration')}
                      onBlur={() => setActiveField(null)}
                      onChange={(e) => {
                        setDurationUnit(e.target.value as DurationUnit);
                        markDirty('duration');
                      }}
                      className="flex-1 bg-surface border border-border text-ink rounded-lg p-2.5 outline-none focus:border-gold-500 disabled:opacity-60"
                    >
                      <option value="minutes">Minutes</option>
                      <option value="hours">Hours</option>
                      <option value="days">Days</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="live-chart-target-price" className="text-sm font-bold block mb-2">Target Price</label>
                  <input
                    id="live-chart-target-price"
                    data-testid="input-target-price"
                    type="number"
                    min="0.00000001"
                    step="any"
                    inputMode="decimal"
                    value={targetPrice}
                    disabled={saving}
                    aria-invalid={targetPrice !== '' && Number(targetPrice) <= 0}
                    onFocus={() => setActiveField('targetPrice')}
                    onBlur={() => setActiveField(null)}
                    onChange={(e) => {
                      setTargetPrice(e.target.value === '' ? '' : Number(e.target.value));
                      markDirty('targetPrice');
                    }}
                    placeholder="Enter target price"
                    className="w-full bg-surface border border-border text-ink rounded-lg p-2.5 outline-none focus:border-gold-500 disabled:opacity-60"
                  />
                  <p className="text-xs text-ink-soft/70 mt-1">Required when Smart Trend is selected.</p>
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-2">
                  <label htmlFor="live-chart-volatility" className="text-sm font-bold block">Volatility Multiplier</label>
                  <span className="text-sm font-mono text-gold-500">{volatility.toFixed(2)}x</span>
                </div>
                <input
                  id="live-chart-volatility"
                  data-testid="input-volatility"
                  type="range"
                  min="0.25"
                  max="3"
                  step="0.05"
                  value={volatility}
                  disabled={saving}
                  onFocus={() => setActiveField('volatility')}
                  onBlur={() => setActiveField(null)}
                  onChange={(e) => {
                    setVolatility(parseFloat(e.target.value));
                    markDirty('volatility');
                  }}
                  className="w-full h-2 bg-surface-3 rounded-lg appearance-none cursor-pointer accent-gold-500 disabled:opacity-60"
                />
                <div className="flex justify-between text-xs text-ink-faint mt-1">
                  <span>Low (0.25x)</span>
                  <span>Normal (1.0x)</span>
                  <span>Extreme (3.0x)</span>
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-2">
                  <label htmlFor="live-chart-tick-interval" className="text-sm font-bold block">Tick Interval (Speed)</label>
                  <span className="text-sm font-mono text-gold-500">{tickInterval}ms</span>
                </div>
                <input
                  id="live-chart-tick-interval"
                  data-testid="input-tick-interval"
                  type="range"
                  min="250"
                  max="2000"
                  step="50"
                  value={tickInterval}
                  disabled={saving}
                  onFocus={() => setActiveField('interval')}
                  onBlur={() => setActiveField(null)}
                  onChange={(e) => {
                    setTickInterval(parseInt(e.target.value, 10));
                    markDirty('interval');
                  }}
                  className="w-full h-2 bg-surface-3 rounded-lg appearance-none cursor-pointer accent-gold-500 disabled:opacity-60"
                />
                <div className="flex justify-between text-xs text-ink-faint mt-1">
                  <span>Fast (250ms)</span>
                  <span>Slow (2000ms)</span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-border flex items-center justify-between gap-4">
              <p className="text-xs text-ink-soft/70" aria-live="polite">
                {dirtyFields.size > 0 ? 'Unsaved changes' : 'All changes saved'}
              </p>
              <button
                type="submit"
                data-testid="button-save-market-control"
                disabled={saving}
                className="bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold py-2.5 px-6 rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Settings
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
