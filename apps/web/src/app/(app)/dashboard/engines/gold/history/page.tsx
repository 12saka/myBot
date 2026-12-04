'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { 
  History, 
  Activity, 
  TrendingUp, 
  TrendingDown, 
  RefreshCw, 
  Award, 
  CheckCircle2, 
  XCircle, 
  Clock,
  Filter,
  Calendar,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { GoldHeaderNav } from '@/components/gold/GoldHeaderNav';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

interface HistoryResponse {
  metrics: {
    totalSignals: number;
    activeSignals?: number;
    unfilledSignals?: number;
    evaluatedSignals?: number;
    wins?: number;
    losses?: number;
    breakevens?: number;
    winRate: number | null;
    avgRiskReward: number | null;
    profitFactor: number | null;
    totalPnlR: number;
  };
  phase3ScaleUp?: {
    sampleSizeReached: boolean;
    completedTrades: number;
    targetTrades: number;
    scaleUpUnlocked: boolean;
    gate1_winRate: {
      passed: boolean;
      actualWinRatePct: number | null;
      targetWinRatePct: number;
      actionIfMet: string;
      actionIfMissed: string;
    };
    gate2_netPnl: {
      passed: boolean;
      netRealizedR: number;
      targetNetR: number;
      fullStopLosses: number;
      earlyInvalidationCuts: number;
      actionIfMet: string;
      actionIfMissed: string;
    };
    gate3_calibration: {
      passed: boolean;
      avgPredictedWinProbPct: number | null;
      actualWinRatePct: number | null;
      calibrationErrorPct: number | null;
      absCalibrationErrorPct: number | null;
      maxAllowedErrorPct: number;
      actionIfMet: string;
      actionIfMissed: string;
    };
    modelBreakdown: Array<{
      model: string;
      trades: number;
      wins: number;
      losses: number;
      breakevens: number;
      actualWinRatePct: number | null;
      predictedWinProbPct: number;
      calibrationErrorPct: number | null;
      netRealizedR: number;
      recalibrationDelta: number;
      statusAction: string;
    }>;
    recommendedAction: string;
  };
  signals: any[];
}

export default function GoldHistoryPage() {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'WINS' | 'LOSSES' | 'BREAKEVEN'>('ALL');
  const [timeframeFilter, setTimeframeFilter] = useState<'ALL' | '24H' | '7D' | '30D'>('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 50;

  const fetchData = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch<HistoryResponse>('/api/v2/signals/gold/history');
      setData(res);
      setError(null);
    } catch (e: any) {
      console.error('[GoldHistory] error:', e);
      setError(e?.message || 'Unable to sync verified Gold signal history');
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(() => fetchData(), 20000);
    return () => clearInterval(interval);
  }, []);

  const m = data?.metrics;
  const signals = data?.signals || [];

  const filteredSignals = useMemo(() => {
    return signals.filter((sig) => {
      if (directionFilter !== 'ALL' && sig.direction !== directionFilter) return false;

      const state = sig.lifecycleState || (sig.aiReasoning as any)?.status || 'CLOSED';
      const outcome = sig.outcome || (sig.aiReasoning as any)?.outcome || null;
      const hasNumericR = typeof sig.realizedR === 'number';
      const isTp = hasNumericR ? sig.realizedR > 0 : (outcome?.includes('TP') || state === 'TP1_HIT' || state === 'TP2_HIT');
      const isSl = hasNumericR ? sig.realizedR < 0 : (outcome === 'SL_HIT' || state === 'SL_HIT');
      const isBe = hasNumericR ? sig.realizedR === 0 : (outcome === 'BREAKEVEN');
      const isUnfilled = !sig.isFilled && ['EXPIRED', 'CANCELLED', 'INVALIDATED'].includes(state);

      if (outcomeFilter === 'WINS' && !isTp) return false;
      if (outcomeFilter === 'LOSSES' && !isSl) return false;
      if (outcomeFilter === 'BREAKEVEN' && !isBe) return false;

      if (timeframeFilter !== 'ALL') {
        const ageMs = Date.now() - new Date(sig.createdAt).getTime();
        if (timeframeFilter === '24H' && ageMs > 24 * 60 * 60 * 1000) return false;
        if (timeframeFilter === '7D' && ageMs > 7 * 24 * 60 * 60 * 1000) return false;
        if (timeframeFilter === '30D' && ageMs > 30 * 24 * 60 * 60 * 1000) return false;
      }

      return true;
    });
  }, [signals, directionFilter, outcomeFilter, timeframeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredSignals.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedSignals = filteredSignals.slice((safeCurrentPage - 1) * PAGE_SIZE, safeCurrentPage * PAGE_SIZE);

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <div className="h-12 w-12 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <p className="text-sm font-semibold text-slate-400">Loading Verified Institutional Signal History...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-2 sm:px-4 py-4">
      <GoldHeaderNav />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white flex items-center gap-2">
            <History className="text-amber-400" size={22} />
            Verified Historical Signal Ledger & Performance
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Immutable trade ledger tracking realized R-multiples, execution fills, and 90-day retained audit records.
          </p>
        </div>
        <button
          onClick={() => fetchData(true)}
          disabled={refreshing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 border border-white/10 transition-all cursor-pointer"
        >
          <RefreshCw size={12} className={cn(refreshing && "animate-spin")} />
          {refreshing ? 'Syncing...' : 'Live Sync'}
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <XCircle size={15} className="text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => fetchData(true)}
            className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-bold text-rose-200 self-start sm:self-center cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Institutional Track Record KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/20 text-center">
          <div className="text-[10px] uppercase font-bold text-slate-400">Audited Win Rate</div>
          <div className="text-2xl font-black font-mono text-emerald-400 mt-1">
            {m?.winRate !== null && m?.winRate !== undefined ? `${m.winRate}%` : '—'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 font-mono">Filled Trades Only</div>
        </div>

        <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/20 text-center">
          <div className="text-[10px] uppercase font-bold text-slate-400">Profit Factor</div>
          <div className="text-2xl font-black font-mono text-amber-300 mt-1">
            {m?.profitFactor !== null && m?.profitFactor !== undefined ? m.profitFactor : '—'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 font-mono">Gross Gain / Loss</div>
        </div>

        <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/20 text-center">
          <div className="text-[10px] uppercase font-bold text-slate-400">Average R:R</div>
          <div className="text-2xl font-black font-mono text-white mt-1">
            {m?.avgRiskReward !== null && m?.avgRiskReward !== undefined ? `1:${m.avgRiskReward}` : '—'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 font-mono">Realized Payoff</div>
        </div>

        <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/20 text-center">
          <div className="text-[10px] uppercase font-bold text-slate-400">Net Realized PnL</div>
          <div className="text-2xl font-black font-mono text-emerald-400 mt-1">
            {m?.totalPnlR !== undefined ? `${m.totalPnlR >= 0 ? '+' : ''}${m.totalPnlR}R` : '—'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 font-mono">Cumulative Edge</div>
        </div>
      </div>

      {/* Phase 3: Review & Scale-Up Gate Audit (15-Trade Calibration & Per-Model Expectancy Matrix) */}
      {data?.phase3ScaleUp && (() => {
        const p3 = data.phase3ScaleUp;
        return (
          <div className="rounded-2xl bg-[#0B0F17] border border-amber-500/30 p-5 shadow-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
              <div className="flex items-center gap-2">
                <Award size={18} className={p3.scaleUpUnlocked ? "text-emerald-400" : "text-amber-400"} />
                <div>
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span>Phase 3: Review & Scale-Up Gate (15-Trade Calibration & Expectancy Audit)</span>
                    <span className={cn(
                      "px-2 py-0.5 rounded text-[10px] font-mono font-bold border",
                      p3.scaleUpUnlocked
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                        : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                    )}>
                      {p3.scaleUpUnlocked ? 'FULL SCALE UNLOCKED (0.50% A / 1.00% A+)' : `VALIDATION SAMPLE: ${p3.completedTrades}/${p3.targetTrades} TRADES`}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">{p3.recommendedAction}</p>
                </div>
              </div>
            </div>

            {/* 3 Scale-Up Gate Threshold Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
              <div className={cn(
                "p-3.5 rounded-xl border space-y-1",
                p3.gate1_winRate.passed ? "bg-emerald-950/15 border-emerald-500/25" : "bg-black/40 border-white/10"
              )}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">1. TP1 Hit Rate (≥55%)</span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-bold",
                    p3.gate1_winRate.passed ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                  )}>
                    {p3.gate1_winRate.actualWinRatePct !== null ? `${p3.gate1_winRate.actualWinRatePct}%` : 'AWAITING FILLS'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  {p3.gate1_winRate.passed ? p3.gate1_winRate.actionIfMet : p3.gate1_winRate.actionIfMissed}
                </p>
              </div>

              <div className={cn(
                "p-3.5 rounded-xl border space-y-1",
                p3.gate2_netPnl.passed ? "bg-emerald-950/15 border-emerald-500/25" : "bg-black/40 border-white/10"
              )}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">2. Net Realized R (≥+4.0R)</span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-bold",
                    p3.gate2_netPnl.passed ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                  )}>
                    {p3.gate2_netPnl.netRealizedR >= 0 ? `+${p3.gate2_netPnl.netRealizedR}R` : `${p3.gate2_netPnl.netRealizedR}R`}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Full -1.0R Stops: <strong className="text-rose-300">{p3.gate2_netPnl.fullStopLosses}</strong> • Early -0.45R Cuts: <strong className="text-cyan-300">{p3.gate2_netPnl.earlyInvalidationCuts}</strong>
                </p>
              </div>

              <div className={cn(
                "p-3.5 rounded-xl border space-y-1",
                p3.gate3_calibration.passed ? "bg-emerald-950/15 border-emerald-500/25" : "bg-black/40 border-white/10"
              )}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">3. Calibration Error (≤±8%)</span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-bold",
                    p3.gate3_calibration.passed ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                  )}>
                    {p3.gate3_calibration.calibrationErrorPct !== null
                      ? `${p3.gate3_calibration.calibrationErrorPct > 0 ? '+' : ''}${p3.gate3_calibration.calibrationErrorPct}%`
                      : 'AWAITING FILLS'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Predicted P(TP1): <strong className="text-white">{p3.gate3_calibration.avgPredictedWinProbPct ?? '—'}%</strong> vs Actual: <strong className="text-emerald-300">{p3.gate3_calibration.actualWinRatePct ?? '—'}%</strong>
                </p>
              </div>
            </div>

            {/* Per-Model Expectancy & Auto-Calibration Table */}
            <div className="overflow-x-auto pt-1">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-black/40 text-[10px] font-bold text-slate-400 uppercase border-b border-white/5">
                  <tr>
                    <th className="py-2 px-3">Entry Model</th>
                    <th className="py-2 px-3">Trades (W/L/BE)</th>
                    <th className="py-2 px-3">Pred. P(TP1)</th>
                    <th className="py-2 px-3">Actual TP1 %</th>
                    <th className="py-2 px-3">Calib. Error</th>
                    <th className="py-2 px-3">Net Realized R</th>
                    <th className="py-2 px-3 text-right">Calibration Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {p3.modelBreakdown.map((mb, idx) => (
                    <tr key={idx} className="hover:bg-white/5">
                      <td className="py-2.5 px-3 font-bold text-white">{mb.model}</td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {mb.trades} ({mb.wins}W / {mb.losses}L / {mb.breakevens}BE)
                      </td>
                      <td className="py-2.5 px-3 text-amber-300">{mb.predictedWinProbPct}%</td>
                      <td className="py-2.5 px-3 text-emerald-400 font-bold">
                        {mb.actualWinRatePct !== null ? `${mb.actualWinRatePct}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {mb.calibrationErrorPct !== null ? `${mb.calibrationErrorPct > 0 ? '+' : ''}${mb.calibrationErrorPct}%` : '—'}
                      </td>
                      <td className={cn("py-2.5 px-3 font-bold", mb.netRealizedR >= 0 ? "text-emerald-400" : "text-rose-400")}>
                        {mb.netRealizedR >= 0 ? `+${mb.netRealizedR.toFixed(2)}R` : `${mb.netRealizedR.toFixed(2)}R`}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <span className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-bold border",
                          mb.statusAction === 'CALIBRATION_LOCKED'
                            ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                            : mb.statusAction === 'AUTO_TIGHTENED_GATE'
                              ? "bg-rose-500/20 text-rose-300 border-rose-500/30"
                              : mb.statusAction === 'AUTO_BOOSTED_WEIGHT'
                                ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/30"
                                : "bg-slate-800 text-slate-300 border-slate-700"
                        )}>
                          {mb.statusAction} {mb.recalibrationDelta !== 0 ? `(${mb.recalibrationDelta > 0 ? '+' : ''}${Math.round(mb.recalibrationDelta * 100)}%)` : ''}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Filter Toolbar (Part G & Phase 7) */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#0B0F17] border border-white/10 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-slate-400 font-semibold mr-1">
            <Filter size={13} />
            <span>Filters:</span>
          </div>

          {/* Direction Filter */}
          <div className="flex items-center rounded-xl bg-black/40 border border-white/5 p-1 gap-1">
            {(['ALL', 'BUY', 'SELL'] as const).map((dir) => (
              <button
                key={dir}
                onClick={() => { setDirectionFilter(dir); setCurrentPage(1); }}
                className={cn(
                  "px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer",
                  directionFilter === dir
                    ? "bg-amber-500 text-slate-950 shadow"
                    : "text-slate-400 hover:text-white"
                )}
              >
                {dir}
              </button>
            ))}
          </div>

          {/* Outcome Filter */}
          <div className="flex items-center rounded-xl bg-black/40 border border-white/5 p-1 gap-1">
            {(['ALL', 'WINS', 'LOSSES', 'BREAKEVEN'] as const).map((out) => (
              <button
                key={out}
                onClick={() => { setOutcomeFilter(out); setCurrentPage(1); }}
                className={cn(
                  "px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer",
                  outcomeFilter === out
                    ? "bg-amber-500 text-slate-950 shadow"
                    : "text-slate-400 hover:text-white"
                )}
              >
                {out}
              </button>
            ))}
          </div>

          {/* Timeframe Filter */}
          <div className="flex items-center rounded-xl bg-black/40 border border-white/5 p-1 gap-1">
            <Calendar size={12} className="text-slate-500 ml-1.5 mr-0.5" />
            {(['ALL', '24H', '7D', '30D'] as const).map((tf) => (
              <button
                key={tf}
                onClick={() => { setTimeframeFilter(tf); setCurrentPage(1); }}
                className={cn(
                  "px-2 py-1 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer",
                  timeframeFilter === tf
                    ? "bg-amber-500 text-slate-950 shadow"
                    : "text-slate-400 hover:text-white"
                )}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        <div className="text-[11px] font-mono text-slate-400">
          Showing {paginatedSignals.length} of {filteredSignals.length} records (50 per page)
        </div>
      </div>

      {/* Historical Signals Table */}
      <div className="rounded-2xl bg-[#0B0F17] border border-amber-500/25 overflow-hidden shadow-2xl">
        <div className="p-4 border-b border-white/5 flex items-center justify-between">
          <h3 className="text-sm font-bold uppercase tracking-wider text-white">
            Historical Trade Ledger
          </h3>
          <span className="text-xs text-slate-400 font-mono">
            Retained ≥ 90 Days • Page {safeCurrentPage} of {totalPages}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-black/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-white/5">
              <tr>
                <th className="py-3 px-4">Date / Time</th>
                <th className="py-3 px-4">Direction & Strategy</th>
                <th className="py-3 px-4">Entry</th>
                <th className="py-3 px-4">Stop Loss</th>
                <th className="py-3 px-4">Take Profit</th>
                <th className="py-3 px-4">MFE / MAE & Hold</th>
                <th className="py-3 px-4">Lifecycle State</th>
                <th className="py-3 px-4 text-right">Realized R</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {paginatedSignals.length > 0 ? (
                paginatedSignals.map((sig) => {
                  const state = sig.lifecycleState || (sig.aiReasoning as any)?.status || 'CLOSED';
                  const outcome = sig.outcome || (sig.aiReasoning as any)?.outcome || null;
                  const realizedR = sig.realizedR;
                  const hasNumericR = typeof realizedR === 'number';
                  const isTp = hasNumericR ? realizedR > 0 : (outcome?.includes('TP') || state === 'TP1_HIT' || state === 'TP2_HIT');
                  const isSl = hasNumericR ? realizedR < 0 : (outcome === 'SL_HIT' || state === 'SL_HIT');
                  const isBe = hasNumericR ? realizedR === 0 : (outcome === 'BREAKEVEN');
                  const isUnfilled = !sig.isFilled && ['EXPIRED', 'CANCELLED', 'INVALIDATED'].includes(state);
                  const initialSl = Number((sig.aiReasoning as any)?.initialStopLoss || sig.stopLoss || 0);
                  const slPips = Math.round(Math.abs(Number(sig.entryPrice || 0) - initialSl) * 10);
                  const mfeR = typeof sig.mfeR === 'number' ? sig.mfeR : (sig.aiReasoning as any)?.mfeR;
                  const maeR = typeof sig.maeR === 'number' ? sig.maeR : (sig.aiReasoning as any)?.maeR;
                  const holdMins = typeof sig.holdingDurationMinutes === 'number' ? sig.holdingDurationMinutes : (sig.aiReasoning as any)?.holdingDurationMinutes;

                  return (
                    <tr key={sig.id} className="hover:bg-white/5 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                        <div className="text-[11px] text-slate-300">
                          <span className="text-[9px] uppercase text-slate-500 mr-1">Pub:</span>
                          {new Date(sig.createdAt).toLocaleDateString()} {new Date(sig.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        {sig.isFilled && sig.filledAt ? (
                          <div className="text-[10px] text-emerald-400 mt-0.5">
                            <span className="text-[9px] uppercase text-emerald-500/80 mr-1">Hit:</span>
                            {new Date(sig.filledAt).toLocaleDateString()} {new Date(sig.filledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Entry: Not Hit
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className={cn(
                            "px-2 py-0.5 rounded text-[10px] font-mono font-bold",
                            sig.direction === 'BUY' ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" : "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                          )}>
                            {sig.direction}
                          </span>
                          <span className="text-[11px] text-slate-300 font-semibold truncate max-w-[150px]">
                            {sig.strategy || (sig.aiReasoning as any)?.strategy || 'Institutional Core'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-white">
                        ${Number(sig.entryPrice || 0).toFixed(2)}
                        {sig.fillPrice && sig.fillPrice !== sig.entryPrice && (
                          <span className="text-[10px] text-slate-500 block">Filled: ${Number(sig.fillPrice).toFixed(2)}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-rose-400">
                        ${Number(sig.stopLoss || 0).toFixed(2)}
                        {slPips > 0 && (
                          <span className="text-[10px] text-slate-500 block">{slPips} pips</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-emerald-400">
                        ${Number(sig.takeProfit1 || sig.takeProfit || 0).toFixed(2)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px]">
                        {typeof mfeR === 'number' || typeof maeR === 'number' ? (
                          <div>
                            <span className="text-emerald-400">+{Number(mfeR || 0).toFixed(2)}R</span>
                            <span className="text-slate-500"> / </span>
                            <span className="text-rose-400">{Number(maeR || 0).toFixed(2)}R</span>
                            {typeof holdMins === 'number' && holdMins > 0 && (
                              <span className="text-[10px] text-slate-500 block">{holdMins}m hold</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={cn(
                          "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                          isTp ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" :
                          isSl ? "bg-rose-500/20 text-rose-400 border border-rose-500/30" :
                          isBe ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/30" :
                          isUnfilled ? "bg-slate-800 text-slate-400 border border-slate-700" :
                          "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                        )}>
                          {outcome ? outcome.replace(/_/g, ' ') : state.replace(/_/g, ' ')}
                        </span>
                        {sig.closeReason && (
                          <span className="text-[9px] text-slate-500 block mt-0.5 font-mono">
                            {sig.closeReason.replace(/_/g, ' ')}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold">
                        {realizedR !== null && realizedR !== undefined ? (
                          <span className={realizedR > 0 ? "text-emerald-400" : realizedR < 0 ? "text-rose-400" : "text-cyan-400"}>
                            {realizedR > 0 ? `+${realizedR}R` : `${realizedR}R`}
                          </span>
                        ) : (
                          <span className="text-slate-600 font-normal">
                            {isUnfilled ? 'Unfilled' : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 font-mono">
                    No signals found matching the selected filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Navigation Footer */}
        {totalPages > 1 && (
          <div className="p-3 border-t border-white/5 bg-black/40 flex items-center justify-between text-xs">
            <span className="text-slate-400 font-mono text-[11px]">
              Page {safeCurrentPage} of {totalPages} ({filteredSignals.length} total signals)
            </span>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safeCurrentPage <= 1}
                className={cn(
                  "flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all",
                  safeCurrentPage <= 1
                    ? "border-white/5 text-slate-600 cursor-not-allowed"
                    : "border-white/10 text-slate-300 hover:bg-white/5 cursor-pointer"
                )}
              >
                <ChevronLeft size={14} />
                <span>Prev</span>
              </button>

              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage >= totalPages}
                className={cn(
                  "flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all",
                  safeCurrentPage >= totalPages
                    ? "border-white/5 text-slate-600 cursor-not-allowed"
                    : "border-white/10 text-slate-300 hover:bg-white/5 cursor-pointer"
                )}
              >
                <span>Next</span>
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Area 10: Confidence Calibration & Net Expectancy Audit (Computed Strictly From Closed Filled Trades) */}
      {(() => {
        const closedFilled = signals.filter(
          (s: any) => s.isFilled && (s.lifecycleState === 'CLOSED' || s.outcome) && typeof s.realizedR === 'number'
        );
        const bucketsDef = [
          { label: '50-59%', lo: 50, hi: 59.99 },
          { label: '60-69%', lo: 60, hi: 69.99 },
          { label: '70-79%', lo: 70, hi: 79.99 },
          { label: '80-89%', lo: 80, hi: 89.99 },
          { label: '90-100%', lo: 90, hi: 100 }
        ];
        const brierTerms = closedFilled.map((s: any) => {
          const prob = Math.max(0, Math.min(1, Number(s.winProbability ?? 50) / 100));
          const y = Number(s.realizedR) > 0 ? 1 : 0;
          return (prob - y) ** 2;
        });
        const brier = brierTerms.length > 0
          ? Number((brierTerms.reduce((a, b) => a + b, 0) / brierTerms.length).toFixed(4))
          : null;
        const wins = closedFilled.filter((s: any) => Number(s.realizedR) > 0);
        const losses = closedFilled.filter((s: any) => Number(s.realizedR) <= 0);
        const pw = closedFilled.length > 0 ? wins.length / closedFilled.length : 0;
        const pl = closedFilled.length > 0 ? losses.length / closedFilled.length : 0;
        const avgW = wins.length > 0 ? wins.reduce((a: number, s: any) => a + Number(s.realizedR), 0) / wins.length : 0;
        const avgL = losses.length > 0 ? Math.abs(losses.reduce((a: number, s: any) => a + Number(s.realizedR), 0) / losses.length) : 0;
        const netExpectancy = Number(((pw * avgW) - (pl * avgL)).toFixed(3));

        return (
          <div className="p-5 rounded-3xl bg-[#0B0F17] border border-white/10 space-y-3 font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">Confidence Calibration & Net Expectancy Audit</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Computed strictly from {closedFilled.length} closed filled XAU/USD trades (zero unfilled/synthetic records).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className={cn(
                  "px-2.5 py-1 rounded-lg border font-bold",
                  netExpectancy >= 0 ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300" : "bg-rose-500/15 border-rose-500/30 text-rose-300"
                )}>
                  Net Expectancy: {netExpectancy >= 0 ? '+' : ''}{netExpectancy}R
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-purple-500/15 border border-purple-500/30 text-purple-200 font-bold">
                  Brier Score: {brier !== null ? brier : 'N/A'}
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="text-slate-500 border-b border-white/5">
                  <tr>
                    <th className="py-1.5 pr-3">Engine Confidence</th>
                    <th className="py-1.5 px-3">Closed Trades</th>
                    <th className="py-1.5 px-3">Actual Win Rate</th>
                    <th className="py-1.5 px-3">Avg Realized R</th>
                    <th className="py-1.5 pl-3">Avg MAE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-slate-300">
                  {bucketsDef.map((b) => {
                    const grp = closedFilled.filter((s: any) => {
                      const wp = Number(s.winProbability ?? 0);
                      return wp >= b.lo && wp <= b.hi;
                    });
                    const wr = grp.length > 0 ? ((grp.filter((s: any) => Number(s.realizedR) > 0).length / grp.length) * 100).toFixed(1) : null;
                    const avgR = grp.length > 0 ? (grp.reduce((a: number, s: any) => a + Number(s.realizedR), 0) / grp.length).toFixed(3) : null;
                    const maeVals = grp.map((s: any) => s.maeR).filter((v: any) => typeof v === 'number');
                    const avgMae = maeVals.length > 0 ? (maeVals.reduce((a: number, v: number) => a + v, 0) / maeVals.length).toFixed(2) : null;
                    return (
                      <tr key={b.label}>
                        <td className="py-1.5 pr-3 font-bold text-white">{b.label}</td>
                        <td className="py-1.5 px-3">{grp.length}</td>
                        <td className="py-1.5 px-3">{wr !== null ? `${wr}%` : '—'}</td>
                        <td className="py-1.5 px-3">{avgR !== null ? `${Number(avgR) >= 0 ? '+' : ''}${avgR}R` : '—'}</td>
                        <td className="py-1.5 pl-3 text-rose-300">{avgMae !== null ? `${avgMae}R` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
