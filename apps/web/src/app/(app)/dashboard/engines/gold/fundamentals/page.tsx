'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  Globe2, 
  Activity, 
  ShieldCheck, 
  ShieldAlert, 
  TrendingUp, 
  TrendingDown, 
  RefreshCw,
  Clock,
  AlertTriangle
} from 'lucide-react';
import { GoldHeaderNav } from '@/components/gold/GoldHeaderNav';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { GoldMacroBarometer } from '@trademind/shared';

interface FundamentalsResponse {
  symbol: string;
  macro: GoldMacroBarometer;
  sessionName: string;
}

export default function GoldFundamentalsPage() {
  const [data, setData] = useState<FundamentalsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch<FundamentalsResponse>('/api/v2/signals/gold/fundamentals');
      setData(res);
      setError(null);
    } catch (e: any) {
      console.error('[GoldFundamentals] error:', e);
      setError(e?.message || 'Unable to sync live Gold macro & ForexFactory feed');
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(() => fetchData(), 15000);
    return () => clearInterval(interval);
  }, []);

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <div className="h-12 w-12 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <p className="text-sm font-semibold text-slate-400">Loading Intermarket Macro & ForexFactory Shield...</p>
      </div>
    );
  }

  const macro = data?.macro;

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-2 sm:px-4 py-4">
      <GoldHeaderNav />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
            <Globe2 className="text-amber-400 shrink-0" size={22} />
            Macro Intermarket & News Impact Shield
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            US Dollar Index (DXY), 10-Year Treasury Yields (^TNX), Real Yield Proxies, and ForexFactory Blackout Shield.
          </p>
        </div>
        <button
          onClick={() => fetchData(true)}
          disabled={refreshing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 border border-white/10 transition-all cursor-pointer shrink-0"
        >
          <RefreshCw size={12} className={cn(refreshing && "animate-spin")} />
          {refreshing ? 'Syncing...' : 'Sync Macro'}
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-rose-400 shrink-0" />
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

      {/* Macro Drivers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* DXY */}
        <div className="p-6 rounded-2xl bg-[#0B0F17] border border-amber-500/20 shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-400">US Dollar Index</span>
            <span className="text-xs font-bold font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
              DX-Y.NYB
            </span>
          </div>
          <div className="text-3xl font-black font-mono text-white">
            {macro?.dxyPrice ? macro.dxyPrice.toFixed(2) : '—'}
          </div>
          <div className="space-y-2 pt-2 border-t border-white/5 text-xs text-slate-400">
            <div className="flex justify-between">
              <span>Hourly Drift:</span>
              <span className={cn(
                "font-mono font-bold",
                (macro?.dxyChange1h || 0) > 0 ? "text-rose-400" : "text-emerald-400"
              )}>
                {macro?.dxyChange1h !== undefined ? `${macro.dxyChange1h > 0 ? '+' : ''}${macro.dxyChange1h}%` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Macro Pressure on Gold:</span>
              <span className="font-bold text-slate-200">
                {(macro?.dxyChange1h || 0) > 0.08 ? 'Bearish Headwind' : (macro?.dxyChange1h || 0) < -0.08 ? 'Bullish Tail-flow' : 'Neutral Drift'}
              </span>
            </div>
          </div>
        </div>

        {/* US 10Y Yields */}
        <div className="p-6 rounded-2xl bg-[#0B0F17] border border-amber-500/20 shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-400">10-Year Treasury Yield</span>
            <span className="text-xs font-bold font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
              ^TNX
            </span>
          </div>
          <div className="text-3xl font-black font-mono text-white">
            {macro?.us10yYield ? `${macro.us10yYield.toFixed(2)}%` : '—'}
          </div>
          <div className="space-y-2 pt-2 border-t border-white/5 text-xs text-slate-400">
            <div className="flex justify-between items-center">
              <div>
                <div className="flex items-center gap-1.5">
                  <span>Real Yield Proxy:</span>
                  {macro?.isRealYieldLive ? (
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      LIVE FRED TIPS
                    </span>
                  ) : (
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                      BENCHMARK
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-500 block">
                  {macro?.isRealYieldLive
                    ? "Live St. Louis Fed 10Y TIPS (DFII10)"
                    : (macro?.breakevenInflationBenchmark
                        ? `US10Y − ${macro.breakevenInflationBenchmark.toFixed(2)}% Breakeven Inflation`
                        : "Awaiting FRED Breakeven Inflation Feed")}
                </span>
              </div>
              <span className="font-mono text-white text-sm">
                {macro?.realYieldProxy !== undefined ? `${macro.realYieldProxy.toFixed(2)}%` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Safe-Haven Appetite:</span>
              <span className="font-bold text-amber-300">
                {macro?.safeHavenDemandScore !== undefined ? `${macro.safeHavenDemandScore}/100` : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* ForexFactory Shield Gate */}
        <div className="p-6 rounded-2xl bg-[#0B0F17] border border-amber-500/20 shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-400">ForexFactory Event Shield</span>
            <span className={cn(
              "text-xs font-bold px-2 py-0.5 rounded-full uppercase",
              macro?.forexFactoryGate === 'CLEAR'
                ? "bg-emerald-500/20 text-emerald-400"
                : (macro?.forexFactoryGate === 'BLACKOUT_ACTIVE' || macro?.forexFactoryGate === 'FEED_OFFLINE')
                ? "bg-rose-500/20 text-rose-400"
                : "bg-amber-500/20 text-amber-300"
            )}>
              {macro?.forexFactoryGate ? macro.forexFactoryGate.replace(/_/g, ' ') : 'VERIFYING'}
            </span>
          </div>
          <div className="text-2xl font-black text-white flex items-center gap-2">
            {macro?.forexFactoryGate === 'CLEAR' ? (
              <ShieldCheck className="text-emerald-400" size={28} />
            ) : (macro?.forexFactoryGate === 'BLACKOUT_ACTIVE' || macro?.forexFactoryGate === 'FEED_OFFLINE') ? (
              <ShieldAlert className="text-rose-400" size={28} />
            ) : (
              <ShieldAlert className="text-amber-400" size={28} />
            )}
            <span>
              {macro?.forexFactoryGate === 'CLEAR'
                ? 'Clear to Execute'
                : macro?.forexFactoryGate === 'BLACKOUT_ACTIVE'
                ? 'Blackout Protected'
                : macro?.forexFactoryGate === 'FEED_OFFLINE'
                ? 'Feed Offline — Halted'
                : macro?.forexFactoryGate === 'POST_NEWS_STABILIZATION'
                ? 'Post-News Stabilization'
                : 'Verifying Shield'}
            </span>
          </div>
          <div className="pt-2 border-t border-white/5 text-xs text-slate-400">
            {macro?.forexFactoryGate === 'FEED_OFFLINE' ? (
              <span className="text-rose-400 font-medium">
                Economic calendar feed unreachable or stale (&gt;24h). Fail-closed halt active until calendar sync restores.
              </span>
            ) : macro?.nextHighImpactEvent ? (
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">
                    {new Date(macro.nextHighImpactEvent.timeUtc).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className="font-bold text-slate-200">{macro.nextHighImpactEvent.title}</span>
                </div>
                <div className="text-[11px] text-amber-300 mt-0.5">
                  {macro.nextHighImpactEvent.minutesRemaining > 0
                    ? `In ~${macro.nextHighImpactEvent.minutesRemaining} minutes (USD Impact)`
                    : macro.nextHighImpactEvent.minutesRemaining === 0
                    ? 'Releasing now'
                    : `Released ~${Math.abs(macro.nextHighImpactEvent.minutesRemaining)} minutes ago`}
                </div>
              </div>
            ) : (
              <span>No imminent high-impact tier events in next 60 minutes.</span>
            )}
            <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-between text-[11px] text-slate-500">
              <span>Events In Memory: {macro?.calendarEventsLoaded ?? 0}</span>
              <span>
                {macro?.lastNewsSyncTime ? `News synced ${new Date(macro.lastNewsSyncTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'News syncing...'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* News Momentum & Persistence Engine (Multi-Day Catalyst Memory) */}
      <div className="p-6 rounded-2xl bg-[#0B0F17] border border-amber-500/25 shadow-2xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-4">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Activity size={18} className="text-amber-400" />
              <span>News Momentum & Persistence Engine (NewsEventMemory)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Dynamic 6-dimension persistence scoring, category half-life decay, and failed-headline reversal detection.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] font-mono text-slate-300">
              Stage: {(macro as any)?.newsPersistence?.windowStage || 'MULTI_DAY_REPRICING'}
            </span>
            <span className={cn(
              "px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border",
              (macro as any)?.newsPersistence?.isMarketReversed
                ? "bg-rose-500/20 text-rose-300 border-rose-500/30"
                : (macro as any)?.newsPersistence?.isReactionPersisting
                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                : "bg-amber-500/20 text-amber-300 border-amber-500/30"
            )}>
              Score: {(macro as any)?.newsPersistence?.overallNewsScore ?? 50}/100 • {(macro as any)?.newsPersistence?.recommendedAction || 'NEUTRAL'}
            </span>
          </div>
        </div>

        {(macro as any)?.newsPersistence?.topTheme ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-mono font-bold">
                    {(macro as any).newsPersistence.topTheme.category}
                  </span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-mono font-bold",
                    (macro as any).newsPersistence.topTheme.expectedGoldBias === 'BULLISH'
                      ? "bg-emerald-500/20 text-emerald-400"
                      : "bg-rose-500/20 text-rose-400"
                  )}>
                    EXPECTED: {(macro as any).newsPersistence.topTheme.expectedGoldBias}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white/10 text-slate-200 text-[10px] font-mono font-bold">
                    STATUS: {(macro as any).newsPersistence.topTheme.status}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  Elapsed: {(macro as any).newsPersistence.topTheme.decayHoursElapsed}h (Half-Life: {(macro as any).newsPersistence.topTheme.halfLifeHours || 48}h)
                </span>
              </div>
              <div className="text-sm font-bold text-white">
                {(macro as any).newsPersistence.topTheme.title}
              </div>
              {(macro as any).newsPersistence.topTheme.reversalReason && (
                <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 font-medium">
                  ⚠️ {(macro as any).newsPersistence.topTheme.reversalReason}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'News Importance', val: (macro as any).newsPersistence.topTheme.importanceScore },
                { label: 'Gold Relevance', val: (macro as any).newsPersistence.topTheme.goldRelevance },
                { label: 'Price Confirm', val: (macro as any).newsPersistence.topTheme.priceConfirmation },
                { label: 'DXY Confirm', val: (macro as any).newsPersistence.topTheme.dxyConfirmation },
                { label: 'Yield Confirm', val: (macro as any).newsPersistence.topTheme.yieldConfirmation },
                { label: 'Momentum Persist', val: (macro as any).newsPersistence.topTheme.momentumPersistence }
              ].map((dim, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-black/40 border border-white/5 text-center">
                  <div className="text-[10px] uppercase font-bold text-slate-400">{dim.label}</div>
                  <div className="text-lg font-black font-mono text-amber-300 mt-1">{dim.val}/10</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-black/40 border border-white/5 text-xs text-slate-400 flex items-center justify-between">
            <span>No active geopolitical/tariff/macro shock dominating order flow. Technical SMC structure governs entries.</span>
            <span className="font-mono text-emerald-400 font-bold">MACRO EQUILIBRIUM</span>
          </div>
        )}
      </div>

      {/* 4-Stage Post-News Recovery & Adaptive Market Reassessment (XAU/USD) */}
      {(macro as any)?.postNewsRecovery && (() => {
        const pnr = (macro as any).postNewsRecovery;
        return (
          <div className="p-5 sm:p-6 rounded-2xl bg-[#0B0F17] border border-white/10 shadow-xl space-y-4 font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white font-sans">4-Stage Post-News Recovery & Adaptive Reassessment (XAU/USD)</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">{pnr.summary}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn(
                  "px-2.5 py-1 rounded-lg text-[10px] font-bold border",
                  pnr.stage === 'NORMAL' || pnr.stage === 'STAGE_4_CONFIRMED_SIGNAL'
                    ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                    : pnr.stage === 'STAGE_1_NEWS_BLACKOUT'
                      ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                      : "bg-amber-500/15 border-amber-500/30 text-amber-300"
                )}>
                  {String(pnr.stage).replace(/_/g, ' ')}
                </span>
                {pnr.setupType && pnr.setupType !== 'NONE' && (
                  <span className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                    {String(pnr.setupType).replace(/_/g, ' ')}
                  </span>
                )}
              </div>
            </div>

            {typeof pnr.newsRangeDollars === 'number' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-black/40 border border-white/5">
                  <div className="text-[9px] uppercase text-slate-500">Pre-News Price</div>
                  <div className="font-bold text-white">${Number(pnr.preNewsPrice || 0).toFixed(2)}</div>
                </div>
                <div className="p-3 rounded-xl bg-black/40 border border-white/5">
                  <div className="text-[9px] uppercase text-slate-500">News Reaction Range</div>
                  <div className="font-bold text-amber-300">${Number(pnr.newsLow || 0).toFixed(2)} – ${Number(pnr.newsHigh || 0).toFixed(2)}</div>
                </div>
                <div className="p-3 rounded-xl bg-black/40 border border-white/5">
                  <div className="text-[9px] uppercase text-slate-500">Range Width</div>
                  <div className="font-bold text-white">${Number(pnr.newsRangeDollars || 0).toFixed(2)}</div>
                </div>
                <div className="p-3 rounded-xl bg-black/40 border border-white/5">
                  <div className="text-[9px] uppercase text-slate-500">Anti-Chase Dist</div>
                  <div className="font-bold text-white">{pnr.antiChaseDistanceAtr}x ATR</div>
                </div>
              </div>
            )}

            {Array.isArray(pnr.stabilityChecks) && pnr.stabilityChecks.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
                {pnr.stabilityChecks.map((chk: any, idx: number) => (
                  <div
                    key={idx}
                    className={cn(
                      "p-2.5 rounded-xl border",
                      chk.passed ? "bg-emerald-950/20 border-emerald-500/20" : "bg-amber-950/20 border-amber-500/20"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span className="text-white">{chk.name}</span>
                      <span className={chk.passed ? "text-emerald-400" : "text-amber-300"}>{chk.passed ? 'PASS' : 'WAIT'}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{chk.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
