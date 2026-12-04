'use client';

import React, { useState, useEffect } from 'react';
import {
  Layers,
  Target,
  CheckCircle2,
  AlertTriangle,
  GitBranch,
  BarChart3,
  Clock,
  Copy,
  Zap,
  Compass,
  ArrowUpRight,
  ArrowDownRight
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Badge } from '@/components/ui/Badge';
import { NasdaqHeaderNav } from '@/components/nasdaq/NasdaqHeaderNav';
import { NasdaqAnnotatedChart } from '@/components/nasdaq/NasdaqAnnotatedChart';
import { QuickTradeWidget } from '@/components/dashboard/QuickTradeWidget';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { NasdaqEngineOverviewData } from '@trademind/shared';

function fmtSigned(val?: number | null, decimals = 2, suffix = ''): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(decimals)}${suffix}`;
}

export default function NasdaqEngineDashboardPage() {
  const [data, setData] = useState<NasdaqEngineOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isTradeModalOpen, setIsTradeModalOpen] = useState(false);

  const fetchOverview = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const qs = isManual ? '?forceRefresh=true' : '';
      const res = await apiFetch<NasdaqEngineOverviewData>(`/api/v2/nasdaq/overview${qs}`);
      setData(res);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to connect to live NASDAQ Engine');
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOverview();
    const interval = setInterval(() => fetchOverview(), 20000);
    return () => clearInterval(interval);
  }, []);

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 px-4 text-center">
        <div className="h-12 w-12 rounded-full border-2 border-cyan-500 border-t-transparent animate-spin" />
        <p className="text-sm font-semibold text-slate-400">
          Synchronizing Live NASDAQ (US100) 7-Timeframe, Breadth &amp; Finnhub Telemetry...
        </p>
      </div>
    );
  }

  const p = data?.current_price;
  const spread = data?.spread;
  const session = data?.session;
  const regime = data?.regime;
  const macro = data?.macro;
  const yields = data?.yields;
  const breadth = data?.market_breadth;
  const mtf = data?.mtf_conflict;
  const vp = data?.volume_profile;
  const of = data?.order_flow;
  const newsIntel = data?.news_intelligence;
  const alerts = data?.news_alerts || [];
  const signal = data?.active_signal;
  const execQ = signal?.execution_quality;

  // Real Conditional Analytical Scenarios anchored strictly to live unmitigated FVGs & Liquidity Pools
  const bullFvg = data?.active_fvgs?.find((f) => f.direction === 'BULLISH' && !f.mitigated);
  const bearFvg = data?.active_fvgs?.find((f) => f.direction === 'BEARISH' && !f.mitigated);
  const bslTarget = data?.nearest_liquidity_pools?.find((lp) => (lp.pool_type === 'BSL' || lp.pool_type === 'EQH') && (!p || lp.price > p));
  const sslTarget = data?.nearest_liquidity_pools?.find((lp) => (lp.pool_type === 'SSL' || lp.pool_type === 'EQL') && (!p || lp.price < p));

  const handleCopySignal = () => {
    if (!signal) return;
    const text = [
      'TradeMind Institutional NASDAQ (US100) Setup:',
      `Order: ${signal.direction} ${signal.order_type}`,
      `Strategy: ${signal.strategy}`,
      `Grade: ${signal.signal_grade} (${signal.composite_score}/100)`,
      `Entry: $${signal.entry_price.toFixed(2)}`,
      `Stop Loss: $${signal.stop_loss.toFixed(2)} (-${signal.stop_loss_points.toFixed(1)} pts)`,
      `TP1: $${signal.take_profit_1.toFixed(2)} (Net 1:${signal.risk_reward_tp1.toFixed(2)} R:R)`,
      `TP2: $${signal.take_profit_2.toFixed(2)}`,
      signal.take_profit_3 ? `TP3 Runner: $${signal.take_profit_3.toFixed(2)}` : null,
      `Published: ${signal.published_at_et || signal.created_at_utc}${signal.published_at_eat ? ` | ${signal.published_at_eat}` : ''}`,
    ].filter(Boolean).join('\n');
    navigator.clipboard.writeText(text);
    toast.success('NASDAQ trade parameters copied to clipboard!');
  };

  return (
    <div className="space-y-5 pb-16 max-w-7xl mx-auto px-1 sm:px-2 py-2">
      {/* 1. Luxury NASDAQ Hero Header & Navigation (Gold Parity) */}
      <NasdaqHeaderNav
        currentPrice={p}
        spread={spread}
        session={session?.active_session}
        dataQuality={data?.data_quality}
        refreshing={refreshing}
        onRefresh={() => fetchOverview(true)}
      />

      {/* Error State Banner */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-rose-200">
            <AlertTriangle size={16} className="text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => fetchOverview(true)}
            className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-200 font-bold hover:bg-rose-500/30 cursor-pointer"
          >
            Retry Live Feed
          </button>
        </div>
      )}

      {/* Live News / Blackout / Shock Alerts Banner */}
      {alerts.length > 0 && (
        <div className="space-y-2">
          {alerts.map((alert, idx) => (
            <div
              key={idx}
              className={cn(
                'p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs',
                alert.severity === 'BLACKOUT_ACTIVE' || alert.severity === 'NEWS_SHOCK_RISK'
                  ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                  : 'bg-amber-950/30 border-amber-500/35 text-amber-200'
              )}
            >
              <div className="flex items-start sm:items-center gap-2.5">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <span className="font-mono font-bold mr-2">[{alert.severity}]</span>
                  <span>{alert.message}</span>
                </div>
              </div>
              <Badge
                variant={alert.nasdaq_bias_impact === 'BULLISH_NASDAQ' ? 'green' : 'red'}
                size="sm"
                className="font-mono text-[10px] self-start sm:self-center shrink-0"
              >
                {alert.nasdaq_bias_impact}
              </Badge>
            </div>
          ))}
        </div>
      )}

      {/* 2. Top Metric HUD (Responsive 2 -> 3 -> 6 cols) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <div className="p-3.5 rounded-2xl bg-[#0B0F17] border border-cyan-500/20 space-y-1">
          <span className="text-[10px] uppercase font-mono text-slate-500 font-bold">US100 Live</span>
          <div className="text-lg sm:text-xl font-black font-mono text-cyan-300">
            {p !== undefined ? `$${p.toFixed(2)}` : '—'}
          </div>
          <span className="text-[10px] text-slate-400 font-mono block truncate">
            Spread: {spread !== undefined ? `${spread.toFixed(2)} pts` : '—'}
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0B0F17] border border-cyan-500/20 space-y-1">
          <span className="text-[10px] uppercase font-mono text-slate-500 font-bold">Session &amp; ORB</span>
          <div className="text-sm font-bold text-white truncate">{session?.active_session || '—'}</div>
          <span className="text-[10px] text-emerald-400 font-mono block truncate">
            RTH: {session?.is_rth_open ? 'OPEN' : 'CLOSED'} • ORB: {session?.orb_established ? 'SET' : 'WAIT'}
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0B0F17] border border-cyan-500/20 space-y-1">
          <span className="text-[10px] uppercase font-mono text-slate-500 font-bold">Regime</span>
          <div className="text-sm font-bold text-white truncate">{regime?.condition || '—'}</div>
          <span className="text-[10px] text-cyan-400 font-mono block truncate">
            {regime?.volatility_tier || '—'} ({regime?.atr_percentile?.toFixed(0) ?? '—'}%ile)
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0B0F17] border border-cyan-500/20 space-y-1">
          <span className="text-[10px] uppercase font-mono text-slate-500 font-bold">US 10Y Yield</span>
          <div className="text-lg font-black font-mono text-white">
            {yields?.us10y !== undefined ? `${yields.us10y.toFixed(3)}%` : '—'}
          </div>
          <span
            className={cn(
              'text-[10px] font-mono block truncate',
              yields?.tech_duration_pressure?.includes('HEADWIND') ? 'text-rose-400' : 'text-emerald-400'
            )}
          >
            {yields?.tech_duration_pressure || '—'}
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0B0F17] border border-cyan-500/20 space-y-1">
          <span className="text-[10px] uppercase font-mono text-slate-500 font-bold">VIX / VXN</span>
          <div className="text-lg font-black font-mono text-white">
            {macro?.vix !== undefined ? macro.vix.toFixed(2) : '—'}
            <span className="text-xs text-slate-400 ml-1.5">
              / {breadth?.vxn ? breadth.vxn.toFixed(1) : '—'}
            </span>
          </div>
          <span className="text-[10px] text-slate-400 font-mono block truncate">
            {macro?.risk_sentiment || '—'} • {newsIntel?.sentiment_bias || '—'}
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0B0F17] border border-cyan-500/20 space-y-1">
          <span className="text-[10px] uppercase font-mono text-slate-500 font-bold">34-Sym Breadth</span>
          <div
            className={cn(
              'text-lg font-black font-mono',
              (breadth?.breadth_score ?? 50) >= 58 ? 'text-emerald-400' : (breadth?.breadth_score ?? 50) <= 42 ? 'text-rose-400' : 'text-amber-300'
            )}
          >
            {breadth ? `${breadth.breadth_score}/100` : '—'}
          </div>
          <span className="text-[10px] text-slate-400 font-mono block truncate">
            {breadth ? `${breadth.advancing_count}A/${breadth.declining_count}D • UpV ${breadth.up_volume_pct}%` : '—'}
          </span>
        </div>
      </div>

      {/* 3. Live Interactive Annotated NASDAQ Chart (Gold Parity) */}
      <NasdaqAnnotatedChart data={data} height={480} />

      {/* 4. Active Trade Signal Execution Deck (with Copy + QuickTrade Modal) */}
      {signal && signal.direction !== 'WAIT' ? (
        <div className="rounded-3xl border border-cyan-500/40 bg-gradient-to-r from-cyan-950/40 via-[#0B0F17] to-indigo-950/40 p-5 sm:p-7 shadow-2xl space-y-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={signal.direction === 'BUY' ? 'buy' : 'sell'} size="md" className="font-mono font-bold">
                  {signal.direction} {signal.order_type}
                </Badge>
                <span className="text-xs font-mono font-bold text-cyan-300">{signal.signal_grade}</span>
                <span className="text-xs font-mono text-slate-400">{signal.composite_score}/100</span>
                {signal.lifecycle_status && (
                  <Badge
                    variant={signal.lifecycle_status === 'ACTIVE' || signal.lifecycle_status === 'FILLED' ? 'green' : 'red'}
                    size="sm"
                    className="font-mono text-[10px]"
                  >
                    {signal.lifecycle_status}
                  </Badge>
                )}
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                {signal.strategy.replace(/_/g, ' ')}
              </h2>
              <p className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                <Clock size={12} className="text-cyan-400 shrink-0" />
                <span>Published: <strong className="text-cyan-300">{signal.published_at_et || signal.created_at_utc}</strong></span>
                {signal.published_at_eat && <span>• {signal.published_at_eat}</span>}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleCopySignal}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-white flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Copy size={13} className="text-cyan-400" />
                <span>Copy Setup</span>
              </button>
              <button
                type="button"
                onClick={() => setIsTradeModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:from-cyan-400 hover:to-indigo-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 transition-all cursor-pointer"
              >
                <Zap size={14} />
                <span>QuickTrade Execute</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono">
            <div className="p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[10px] text-slate-500 block uppercase">Entry</span>
              <span className="text-sm sm:text-base font-bold text-white">${signal.entry_price.toFixed(2)}</span>
              {execQ && <span className="text-[9px] text-slate-400 block">Cost: {execQ.total_cost_pts} pts</span>}
            </div>
            <div className="p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[10px] text-slate-500 block uppercase">Stop Loss</span>
              <span className="text-sm sm:text-base font-bold text-rose-400">${signal.stop_loss.toFixed(2)}</span>
              <span className="text-[9px] text-slate-400 block">(-{signal.stop_loss_points.toFixed(1)} pts)</span>
            </div>
            <div className="p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[10px] text-slate-500 block uppercase">TP1 (Net)</span>
              <span className="text-sm sm:text-base font-bold text-emerald-400">${signal.take_profit_1.toFixed(2)}</span>
              <span className="text-[9px] text-slate-400 block">(1:{signal.risk_reward_tp1.toFixed(2)} R:R)</span>
            </div>
            <div className="p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[10px] text-slate-500 block uppercase">TP2</span>
              <span className="text-sm sm:text-base font-bold text-teal-400">${signal.take_profit_2.toFixed(2)}</span>
              <span className="text-[9px] text-slate-400 block">(1:{signal.risk_reward_tp2.toFixed(2)} R:R)</span>
            </div>
            <div className="p-3 rounded-xl bg-black/40 border border-white/5 col-span-2 sm:col-span-1">
              <span className="text-[10px] text-slate-500 block uppercase">TP3 Runner</span>
              <span className="text-sm sm:text-base font-bold text-cyan-300">
                {signal.take_profit_3 ? `$${signal.take_profit_3.toFixed(2)}` : '—'}
              </span>
              <span className="text-[9px] text-slate-400 block">Lots: {signal.recommended_lots} • EV {fmtSigned(signal.expected_value_r, 2, 'R')}</span>
            </div>
          </div>

          <div className="pt-3 border-t border-white/5 flex flex-col sm:flex-row sm:items-center justify-between text-xs text-slate-400 gap-2">
            <span>Confluences: {signal.confluence_reasons.join(' • ')}</span>
            <span className="font-mono text-[11px] text-cyan-300">Invalidation: {signal.invalidation_condition}</span>
          </div>
        </div>
      ) : (
        <div className="p-5 rounded-2xl border border-cyan-500/20 bg-[#0B0F17] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
              <Target size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Pipeline In Vigilant Scanning Mode (Capital Protected)</h3>
              <p className="text-xs text-slate-400">
                No setup has cleared all 13 strategy-specific confirmations, macro/Finnhub shock filters, and execution quality gates.
              </p>
            </div>
          </div>
          <Badge variant="blue" size="md" className="font-mono text-[11px] shrink-0">
            CHALLENGER VETO ACTIVE
          </Badge>
        </div>
      )}

      {/* 5. Dual Conditional Analytical Scenarios (Gold Parity — Strictly Real FVGs & Liquidity Pools) */}
      <div className="rounded-3xl bg-[#0B0F17] border border-white/10 p-5 space-y-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-lg bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <Compass size={16} />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-white flex flex-wrap items-center gap-2">
                <span>Conditional Analytical Scenarios</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  Dual-Scenario Engine
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Live unmitigated SMC zones &amp; liquidity draws monitored continuously. Executable signals publish only when all 13 steps pass.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
            <span className="inline-block h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
            <span>Live 7-TF Scan</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Bullish Scenario */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/20 via-[#0B0F17] to-slate-900/40 border border-emerald-500/30 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ArrowUpRight size={16} className="text-emerald-400" />
                <span className="text-xs font-black text-emerald-300 uppercase tracking-wide">Bullish Scenario (Demand)</span>
              </div>
              <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700">
                CONDITIONAL
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-500 block">Demand FVG</span>
                <span className="font-bold text-emerald-300">{bullFvg ? `$${bullFvg.midpoint.toFixed(2)}` : 'Awaiting'}</span>
              </div>
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-500 block">Invalidation</span>
                <span className="font-bold text-rose-300">{bullFvg ? `$${bullFvg.bottom.toFixed(2)}` : '—'}</span>
              </div>
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-500 block">BSL Draw</span>
                <span className="font-bold text-white">{bslTarget ? `${bslTarget.name} $${bslTarget.price.toFixed(0)}` : '—'}</span>
              </div>
            </div>
          </div>

          {/* Bearish Scenario */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-950/20 via-[#0B0F17] to-slate-900/40 border border-rose-500/30 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ArrowDownRight size={16} className="text-rose-400" />
                <span className="text-xs font-black text-rose-300 uppercase tracking-wide">Bearish Scenario (Supply)</span>
              </div>
              <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700">
                CONDITIONAL
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-500 block">Supply FVG</span>
                <span className="font-bold text-rose-300">{bearFvg ? `$${bearFvg.midpoint.toFixed(2)}` : 'Awaiting'}</span>
              </div>
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-500 block">Invalidation</span>
                <span className="font-bold text-emerald-300">{bearFvg ? `$${bearFvg.top.toFixed(2)}` : '—'}</span>
              </div>
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-500 block">SSL Draw</span>
                <span className="font-bold text-white">{sslTarget ? `${sslTarget.name} $${sslTarget.price.toFixed(0)}` : '—'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 6. MTF Conflict Resolver Strip (7 Timeframes) */}
      {mtf && (
        <div className="p-4 sm:p-5 rounded-3xl bg-[#0B0F17] border border-white/10 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <GitBranch size={16} className="text-cyan-400 shrink-0" />
              <span className="text-sm font-bold text-white">MTF Conflict Resolver:</span>
              <Badge variant="blue" size="sm" className="font-mono text-[11px]">{mtf.classification}</Badge>
              <Badge
                variant={mtf.dominant_bias === 'BULLISH' ? 'green' : mtf.dominant_bias === 'BEARISH' ? 'red' : 'blue'}
                size="sm"
                className="font-mono text-[11px]"
              >
                {mtf.dominant_bias}
              </Badge>
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Permitted: <span className="text-white font-bold">{mtf.permitted_directions.join(', ') || 'NONE'}</span>
              {' • '}Mod: <span className="text-cyan-300">{fmtSigned(mtf.confidence_modifier, 1)}</span>
            </div>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 font-mono text-center">
            {(['1W', '1D', '4H', '1H', '15M', '5M', '1M'] as const).map((tf) => {
              const bias = mtf.timeframe_biases?.[tf] || 'UNAVAILABLE';
              return (
                <div
                  key={tf}
                  className={cn(
                    'p-2 rounded-xl border text-[11px]',
                    bias === 'BULLISH'
                      ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                      : bias === 'BEARISH'
                      ? 'bg-rose-950/30 border-rose-500/30 text-rose-300'
                      : bias === 'UNAVAILABLE'
                      ? 'bg-amber-950/30 border-amber-500/35 text-amber-300'
                      : 'bg-black/40 border-white/5 text-slate-400'
                  )}
                >
                  <div className="text-[10px] text-slate-400">{tf}</div>
                  <div className="font-bold truncate">{bias}</div>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">{mtf.reasoning}</p>
        </div>
      )}

      {/* 7. Two-Column Intelligence Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: 13-Step Confirmation Checklist */}
        <div className="p-5 sm:p-6 rounded-3xl bg-[#0B0F17] border border-white/10 space-y-4">
          <div className="flex items-center justify-between border-b border-white/5 pb-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-cyan-400" />
              <span>13-Step Confirmation Audit</span>
            </h3>
            <span className="text-[10px] font-mono text-slate-500 uppercase">Deterministic Gate</span>
          </div>
          <div className="space-y-2">
            {data?.confirmation_checklist && data.confirmation_checklist.length > 0 ? (
              data.confirmation_checklist.map((step, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-black/40 border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-white/5 text-slate-400 font-mono text-[10px] flex items-center justify-center font-bold shrink-0">
                        {step.step_number}
                      </span>
                      <span className="font-semibold text-white truncate">{step.name}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-mono pl-7 break-words">{step.detail}</p>
                  </div>
                  <Badge
                    variant={step.status === 'PASS' ? 'green' : 'red'}
                    size="sm"
                    className="font-mono text-[10px] self-end sm:self-center shrink-0"
                  >
                    {step.status}
                  </Badge>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-500">No active candidate setup currently in 13-step evaluation.</p>
            )}
          </div>
        </div>

        {/* Right: Order Flow + Liquidity Pools & Top FVGs */}
        <div className="space-y-5">
          <div className="p-5 sm:p-6 rounded-3xl bg-[#0B0F17] border border-white/10 space-y-3">
            <div className="flex items-center justify-between border-b border-white/5 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <BarChart3 size={16} className="text-emerald-400" />
                <span>Volume Profile &amp; Order Flow</span>
              </h3>
              <span className="text-[10px] font-mono text-cyan-300">{vp?.value_area_relation || '—'}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-xs">
              <div className="p-2.5 rounded-xl bg-black/40 border border-white/5">
                <span className="text-[10px] text-slate-500 block">VAL</span>
                <span className="font-bold text-white">{vp ? `$${vp.val.toFixed(1)}` : '—'}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-black/40 border border-cyan-500/20">
                <span className="text-[10px] text-cyan-400 block">POC</span>
                <span className="font-bold text-cyan-300">{vp ? `$${vp.poc.toFixed(1)}` : '—'}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-black/40 border border-white/5">
                <span className="text-[10px] text-slate-500 block">VAH</span>
                <span className="font-bold text-white">{vp ? `$${vp.vah.toFixed(1)}` : '—'}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-xs">
              <div className="p-2.5 rounded-xl bg-black/40 border border-white/5">
                <span className="text-[10px] text-slate-500 block">15M CVD</span>
                <span className={cn('font-bold', (of?.cumulative_delta_15m ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400')}>
                  {of ? fmtSigned(of.cumulative_delta_15m, 0) : '—'}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-black/40 border border-white/5">
                <span className="text-[10px] text-slate-500 block">1M Absorption</span>
                <span className="font-bold text-white">
                  {of?.absorption_detected ? `${of.absorption_side} ABSORB` : 'NONE'}
                </span>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6 rounded-3xl bg-[#0B0F17] border border-cyan-500/20 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/5 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Layers size={16} className="text-cyan-400" />
                <span>Institutional Imbalances, Order Blocks &amp; Liquidity</span>
              </h3>
              <span className="text-[10px] font-mono text-slate-500 uppercase">15M SMC + Session</span>
            </div>
            <div className="space-y-3">
              {/* Unmitigated Order Blocks (Gold Parity) */}
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-cyan-300">Unmitigated Order Blocks</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">15M TF</span>
                </div>
                {data?.active_order_blocks && data.active_order_blocks.length > 0 ? (
                  <div className="space-y-1.5 mt-2">
                    {data.active_order_blocks.slice(0, 4).map((ob, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs text-slate-300 font-mono">
                        <span className={ob.polarity === 'BULLISH' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {ob.polarity} {ob.ob_type === 'BREAKER_BLOCK' ? 'BREAKER' : 'OB'}
                        </span>
                        <span>${Number(ob.low).toFixed(2)} – ${Number(ob.high).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No active unmitigated order blocks in current price window.</p>
                )}
              </div>

              {/* Tactical Fair Value Gaps (Gold Parity) */}
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-emerald-400">Tactical Fair Value Gaps (FVG)</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400">ACTIVE</span>
                </div>
                {data?.active_fvgs && data.active_fvgs.length > 0 ? (
                  <div className="space-y-1.5 mt-2">
                    {data.active_fvgs.slice(0, 4).map((fvg, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 text-xs text-slate-300 font-mono">
                        <span className={fvg.direction === 'BULLISH' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {fvg.timeframe} {fvg.direction} FVG
                        </span>
                        <div className="flex items-center gap-2">
                          <span>${Number(fvg.bottom).toFixed(2)} – ${Number(fvg.top).toFixed(2)}</span>
                          <Badge variant="blue" size="sm" className="text-[10px]">
                            {fvg.composite_quality_score}/100
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No active fair value gaps in current price window.</p>
                )}
              </div>

              {/* Nearest Session & Periodic Liquidity Pools */}
              <div className="pt-1 space-y-2">
                <span className="text-[10px] font-mono uppercase text-slate-500 font-bold">Session &amp; Periodic Liquidity Pools</span>
                {data?.nearest_liquidity_pools && data.nearest_liquidity_pools.length > 0 ? (
                  data.nearest_liquidity_pools.slice(0, 4).map((pool, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white font-mono">{pool.name}</span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-cyan-300 font-mono border border-white/10">
                            {pool.pool_type}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono">Density: {pool.resting_volume_estimate}%</span>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-bold text-white">${pool.price.toFixed(2)}</span>
                        <span className="text-[10px] text-slate-400 block font-mono">{pool.interaction_type}</span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500">Mapping liquidity zones...</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* QuickTrade Execution Modal (Gold Parity) */}
      <QuickTradeWidget
        isOpen={isTradeModalOpen}
        onClose={() => setIsTradeModalOpen(false)}
        defaultSymbol="US100"
        defaultDirection={signal?.direction === 'SELL' ? 'SELL' : 'BUY'}
        aiSignal={
          signal && signal.direction !== 'WAIT'
            ? {
                entry: signal.entry_price,
                stopLoss: signal.stop_loss,
                tp1: signal.take_profit_1,
                tp2: signal.take_profit_2,
                direction: signal.direction,
                orderType: signal.order_type,
                strategy: signal.strategy,
                confidence: signal.composite_score,
              }
            : undefined
        }
      />
    </div>
  );
}
