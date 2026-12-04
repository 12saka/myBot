'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  Flame, 
  Activity, 
  ShieldCheck, 
  Clock, 
  Target, 
  Zap, 
  TrendingUp, 
  TrendingDown, 
  RefreshCw,
  Award,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  SlidersHorizontal,
  Compass,
  Copy,
  CheckCircle2
} from 'lucide-react';
import { GoldHeaderNav } from '@/components/gold/GoldHeaderNav';
import { GoldAnnotatedChart } from '@/components/gold/GoldAnnotatedChart';
import { QuickTradeWidget } from '@/components/dashboard/QuickTradeWidget';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { toast } from 'react-hot-toast';
import type { GoldOverviewData } from '@trademind/shared';

export default function GoldOverviewPage() {
  const [data, setData] = useState<GoldOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isTradeModalOpen, setIsTradeModalOpen] = useState(false);
  const [tradeModalSignal, setTradeModalSignal] = useState<any>(null);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [userEquity, setUserEquity] = useState<number | null>(null);
  const [userEquitySource, setUserEquitySource] = useState<'BROKER' | 'WALLET' | 'NONE'>('NONE');

  const fetchUserEquity = async () => {
    try {
      const [brokerRes, walletRes] = await Promise.allSettled([
        apiFetch<any>('/api/v2/brokers/accounts'),
        apiFetch<any>('/api/v2/wallet')
      ]);
      const brokerEq = brokerRes.status === 'fulfilled' ? Number(brokerRes.value?.summary?.totalEquity || 0) : 0;
      const walletBal = walletRes.status === 'fulfilled' ? Number(walletRes.value?.balance || 0) : 0;
      if (brokerEq > 0) {
        setUserEquity(brokerEq);
        setUserEquitySource('BROKER');
      } else if (walletBal > 0) {
        setUserEquity(walletBal);
        setUserEquitySource('WALLET');
      } else {
        setUserEquity(0);
        setUserEquitySource('NONE');
      }
    } catch {
      setUserEquity(null);
      setUserEquitySource('NONE');
    }
  };

  const fetchOverview = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch<GoldOverviewData>('/api/v2/signals/gold/overview');
      setData(res);
      setError(null);
    } catch (err: any) {
      console.error('[GoldOverview] Fetch error:', err);
      setError(err.message || 'Failed to fetch Gold Engine state');
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOverview();
    fetchUserEquity();
    const interval = setInterval(() => fetchOverview(), 20000);
    return () => clearInterval(interval);
  }, []);

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <div className="h-12 w-12 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <p className="text-sm font-semibold text-slate-400">Loading Gold Engine institutional intelligence...</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 max-w-lg mx-auto text-center px-4">
        <div className="h-12 w-12 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
          <Activity size={24} />
        </div>
        <h2 className="text-lg font-bold text-white">Gold Engine Feed Disconnected</h2>
        <p className="text-xs text-slate-400">{error}</p>
        <button
          onClick={() => { setLoading(true); fetchOverview(true); }}
          className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-2 cursor-pointer transition-colors"
        >
          <RefreshCw size={14} />
          <span>Retry Connection</span>
        </button>
      </div>
    );
  }

  const p = Number(data?.currentPrice) || 0;
  const regime = data?.marketRegime || 'RANGE_BOUND_EQUILIBRIUM';
  const spread = Number(data?.spread) || 0;
  const session = data?.sessionName || 'Active Session';

  const activeSignal = data?.activeSignal;
  const activeSignals: any[] = data?.activeSignals && Array.isArray(data.activeSignals) && data.activeSignals.length > 0
    ? data.activeSignals
    : (activeSignal ? [activeSignal] : []);

  // Selected signal takes precedence for chart level inspection, falling back to primary activeSignal
  const displayedSignal = (selectedSignalId ? activeSignals.find(s => s.id === selectedSignalId) : null) || activeSignals[0] || activeSignal || null;

  const confidenceScore = displayedSignal?.winProbability ?? (data?.confidence ?? 0);
  const confluenceScore = displayedSignal?.confluenceScore ?? (data?.confluenceScore ?? 0);
  // Strictly unify the upper chart bar and HUD with the locked active signal in the execution deck (never display unpersisted phantom levels)
  const activeDirection = displayedSignal ? displayedSignal.direction : 'WAIT';
  const signalGrade = displayedSignal ? ((displayedSignal.aiReasoning as any)?.signalGrade || data?.signalGrade || 'A INSTITUTIONAL') : 'WAIT';
  const orderType = displayedSignal
    ? ((displayedSignal.aiReasoning as any)?.orderType || (displayedSignal.direction === 'BUY' ? 'BUY_LIMIT' : 'SELL_LIMIT'))
    : 'WAIT';

  const preferredEntry = displayedSignal?.entryPrice 
    ? Number(displayedSignal.entryPrice) 
    : (data?.entryPlan?.preferredEntry || 0);
  const stopLoss = displayedSignal?.stopLoss 
    ? Number(displayedSignal.stopLoss) 
    : (data?.riskPlan?.exactStopLoss || 0);
  const tp1 = displayedSignal?.takeProfit1 
    ? Number(displayedSignal.takeProfit1) 
    : (data?.riskPlan?.takeProfit1 || 0);
  const tp2 = (displayedSignal?.takeProfit2 || (displayedSignal?.aiReasoning as any)?.takeProfit2)
    ? Number(displayedSignal?.takeProfit2 || (displayedSignal?.aiReasoning as any)?.takeProfit2)
    : (data?.riskPlan?.takeProfit2 || 0);

  // Real structural levels for Conditional Analytical Scenarios (Strictly bound to real unmitigated Order Blocks — zero ATR projections)
  const struct = data?.structure;
  const tf = data?.multiTf;
  const atr = data?.volatilityAtr15m || 0;

  // Bullish Scenario: Demand expansion from nearest real bullish demand Order Block
  const bullOb = struct?.unmitigatedOrderBlocks?.find(o => o.type === 'BULLISH' && !o.isMitigated && (atr <= 0 || o.midpoint <= p + atr * 0.5));
  const bullTriggerLow = bullOb?.low || 0;
  const bullTriggerHigh = bullOb?.high || 0;
  const bullInvalidation = bullOb && bullTriggerLow > 0 ? parseFloat((bullTriggerLow - Math.max(0.55, atr * 0.18)).toFixed(2)) : 0;
  const nearestBearResistance = struct?.unmitigatedOrderBlocks?.find(o => o.type === 'BEARISH' && !o.isMitigated && o.low > p);
  const bullTarget = bullOb
    ? (nearestBearResistance?.low || (struct?.previousDayHigh && struct.previousDayHigh > bullTriggerHigh ? struct.previousDayHigh : 0))
    : 0;

  // Bearish Scenario: Supply rejection from nearest real bearish supply Order Block
  const bearOb = struct?.unmitigatedOrderBlocks?.find(o => o.type === 'BEARISH' && !o.isMitigated && (atr <= 0 || o.midpoint >= p - atr * 0.5));
  const bearTriggerHigh = bearOb?.high || 0;
  const bearTriggerLow = bearOb?.low || 0;
  const bearInvalidation = bearOb && bearTriggerHigh > 0 ? parseFloat((bearTriggerHigh + Math.max(0.55, atr * 0.18)).toFixed(2)) : 0;
  const nearestBullSupport = struct?.unmitigatedOrderBlocks?.find(o => o.type === 'BULLISH' && !o.isMitigated && o.high < p);
  const bearTarget = bearOb
    ? (nearestBullSupport?.high || (struct?.previousDayLow && struct.previousDayLow > 0 && struct.previousDayLow < bearTriggerLow ? struct.previousDayLow : 0))
    : 0;

  const handleCopySpecificSignal = (sig: any) => {
    const dir = sig.direction || activeDirection;
    const r = sig.aiReasoning || {};
    const ord = r.orderType || (dir === 'BUY' ? 'BUY_LIMIT' : 'SELL_LIMIT');
    const strat = r.strategy || sig.strategy || 'Multi-Timeframe SMC';
    const entry = sig.entryPrice || preferredEntry;
    const sl = sig.stopLoss || stopLoss;
    const tp_1 = sig.takeProfit1 || sig.takeProfit || tp1;
    const tp_2 = sig.takeProfit2 || r.takeProfit2 || tp2;
    const conf = sig.winProbability ?? confidenceScore;
    const confl = sig.confluenceScore ?? r.opportunityScore ?? confluenceScore;

    const text = `TradeMind Institutional Gold Setup:\nAsset: XAU/USD (Gold)\nOrder: ${ord}\nDirection: ${dir}\nStrategy: ${strat}\nEntry: $${Number(entry).toFixed(2)}\nStop Loss: $${Number(sl).toFixed(2)}\nTP1: $${Number(tp_1).toFixed(2)}\nTP2: $${Number(tp_2).toFixed(2)}\nConfidence (P TP1 before SL): ${conf}%\nConfluence: ${confl}/100`;
    navigator.clipboard.writeText(text);
    toast.success('Gold trade parameters copied to clipboard!');
  };

  const handleExecuteSpecificSignal = (sig: any) => {
    setTradeModalSignal(sig);
    setIsTradeModalOpen(true);
  };

  return (
    <div className="space-y-3.5 max-w-7xl mx-auto px-1 sm:px-2 py-2">
      {/* Navigation & Global Bullion Header */}
      <GoldHeaderNav 
        currentPrice={p} 
        spread={spread} 
        regime={regime} 
        session={session} 
      />

      {/* Hero Intelligence Cockpit Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {/* Spot & Spread */}
        <div className="p-3 rounded-xl bg-[#0B0F17] border border-amber-500/20 shadow-lg flex items-center justify-between">
          <div>
            <div className="text-[9px] uppercase font-bold text-slate-400">Spot XAU/USD</div>
            <div className="text-xl font-black font-mono text-amber-400 mt-0.5">
              {p > 0 ? `$${p.toFixed(2)}` : '—'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Spread: <span className="font-mono text-emerald-400 font-bold">{spread > 0 ? `$${spread.toFixed(2)}` : '—'}</span>
            </div>
          </div>
          <div className="h-8 w-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
            <Flame className="text-amber-400" size={16} />
          </div>
        </div>

        {/* Regime State */}
        <div className="p-3 rounded-xl bg-[#0B0F17] border border-amber-500/20 shadow-lg flex items-center justify-between">
          <div>
            <div className="text-[9px] uppercase font-bold text-slate-400">Market Regime</div>
            <div className="text-xs sm:text-sm font-extrabold text-white mt-0.5 truncate">
              {regime.replace(/_/g, ' ')}
            </div>
            <div className="text-[10px] text-amber-400 font-mono mt-0.5">
              Vol: {data?.volatilityPercentile !== undefined ? `${data.volatilityPercentile}%` : '—'}
            </div>
          </div>
          <div className="h-8 w-8 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-center">
            <Activity className="text-purple-400" size={16} />
          </div>
        </div>

        {/* ATR Volatility */}
        <div className="p-3 rounded-xl bg-[#0B0F17] border border-amber-500/20 shadow-lg flex items-center justify-between">
          <div>
            <div className="text-[9px] uppercase font-bold text-slate-400">15M ATR Volatility</div>
            <div className="text-xl font-black font-mono text-white mt-0.5">
              {data?.volatilityAtr15m ? `$${data.volatilityAtr15m.toFixed(2)}` : '—'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Intraday Expected
            </div>
          </div>
          <div className="h-8 w-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center">
            <Layers className="text-cyan-400" size={16} />
          </div>
        </div>

        {/* Setup & Institutional Confidence */}
        <div className="p-3 rounded-xl bg-[#0B0F17] border border-amber-500/20 shadow-lg flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] uppercase font-bold text-slate-400">Setup</span>
              <span className="text-[8px] font-mono px-1 py-0.2 rounded font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {signalGrade}
              </span>
            </div>
            <div className="text-xs sm:text-sm font-extrabold text-amber-300 mt-0.5 truncate flex items-center gap-1">
              <span>{orderType === 'WAIT' ? 'SCANNING (WAIT)' : orderType.replace(/_/g, ' ')}</span>
            </div>
            <div className="text-[10px] font-mono text-emerald-400 font-bold mt-0.5 flex items-center gap-1 flex-wrap">
              <span>{confidenceScore}% Conf</span>
              <span className="text-slate-500">•</span>
              <span className="text-amber-300">{confluenceScore}/100 Confl</span>
              <span className="text-slate-500">•</span>
              <span className="text-slate-400 font-normal">
                EV: {data?.riskPlan?.expectedValueR !== undefined ? `${data.riskPlan.expectedValueR >= 0 ? '+' : ''}${data.riskPlan.expectedValueR.toFixed(2)}R` : '0.00R'}
              </span>
            </div>
          </div>
          <div className="h-8 w-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
            <Target className="text-amber-400" size={16} />
          </div>
        </div>
      </div>

      {/* Stage 1: Key S/R Proximity Banner */}
      {struct?.approachingDecisionArea && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-amber-200 shadow-lg">
          <Compass className="text-amber-400 flex-shrink-0 animate-pulse" size={20} />
          <div className="text-xs">
            <span className="font-bold uppercase tracking-wider text-amber-300 block mb-0.5">
              Stage 1 Telemetry: Approaching Major Key S/R Decision Area
            </span>
            <span className="opacity-90">{struct.decisionAreaDetails || 'Price is within 0.5x ATR of a major structural liquidity level.'}</span>
          </div>
        </div>
      )}

      {/* Main Interactive Annotated Gold Chart (SMC, Order Blocks, FVGs, BOS/CHoCH, Liquidity, Levels) */}
      <GoldAnnotatedChart
        symbol="GOLD"
        defaultTimeframe="15m"
        height={560}
        spotPrice={p}
        externalTradeLevels={{
          entry: preferredEntry || null,
          stopLoss: stopLoss || null,
          takeProfit1: tp1 || null,
          takeProfit2: tp2 || null,
          direction: activeDirection as any,
          orderType: orderType
        }}
      />

      {/* Actionable Institutional Gold Multi-Signal Execution Deck (Up to 3 Concurrent Active Signals) */}
      <div className="space-y-3">
        {/* Phase 1 Controlled Forward Validation Scorecard Banner (Trades 1 to 15) */}
        {(data as any)?.phase1Validation && (() => {
          const p1 = (data as any).phase1Validation;
          const progressPct = Math.min(100, Math.round((p1.completedTrades / Math.max(1, p1.targetTrades)) * 100));
          return (
            <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-[#0B0F17] via-slate-900/90 to-[#0B0F17] border border-amber-500/30 shadow-xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={16} className="text-amber-400" />
                  <span className="text-xs font-black uppercase tracking-wider text-white">
                    {p1.scaleUpUnlocked ? 'Phase 3 Full Production Sizing Active' : 'Phase 1 Controlled Forward Validation (Trades 1–15)'}
                  </span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[9px] font-mono font-bold border",
                    p1.dailyCapTriggered
                      ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                      : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                  )}>
                    {p1.dailyCapTriggered ? 'DAILY LOSS CAP REACHED (PAUSED)' : `HALF-RISK ROLLOUT • MAX SLIPPAGE $${Number(p1.maxSlippageDollars || 0.60).toFixed(2)}`}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-300 flex items-center gap-3">
                  <span>Milestone: <strong className="text-amber-300">{p1.completedTrades}/{p1.targetTrades} Verified Trades</strong></span>
                  <span>•</span>
                  <span>Win Rate: <strong className="text-emerald-400">{p1.winRatePct !== null ? `${p1.winRatePct}%` : '—'}</strong> <span className="text-slate-500">(Target ≥{p1.targetWinRatePct}%)</span></span>
                  <span>•</span>
                  <span>Net PnL: <strong className={cn(p1.netRealizedR >= 0 ? "text-emerald-400" : "text-rose-400")}>{p1.netRealizedR >= 0 ? '+' : ''}{Number(p1.netRealizedR).toFixed(2)}R</strong> <span className="text-slate-500">(Target ≥+{p1.targetNetR}R)</span></span>
                </div>
              </div>

              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-500"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono text-slate-300 pt-0.5">
                <div className="px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/5 flex items-center justify-between">
                  <span className="text-slate-400">Grade A Risk:</span>
                  <span className="font-bold text-amber-300">{Number(p1.tierARiskPercent).toFixed(2)}% Equity</span>
                </div>
                <div className="px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/5 flex items-center justify-between">
                  <span className="text-slate-400">Grade A+ Risk:</span>
                  <span className="font-bold text-emerald-300">{Number(p1.tierAPlusRiskPercent).toFixed(2)}% Equity</span>
                </div>
                <div className="px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/5 flex items-center justify-between">
                  <span className="text-slate-400">Daily Loss Cap:</span>
                  <span className={cn("font-bold", p1.dailyCapTriggered ? "text-rose-400" : "text-slate-200")}>
                    {p1.todayNetR >= 0 ? '+' : ''}{Number(p1.todayNetR).toFixed(2)}R / -2.00R (-1.0%)
                  </span>
                </div>
                <div className="px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/5 flex items-center justify-between">
                  <span className="text-slate-400">Protection Shield:</span>
                  <span className="font-bold text-cyan-300">+1.2R BE • -0.45R Cut</span>
                </div>
              </div>

              {/* Phase 2: 10-Second Pre-Trade Verification Checklist Strip */}
              {(data as any)?.phase2DeskCheck && (() => {
                const p2 = (data as any).phase2DeskCheck;
                return (
                  <div className="pt-2 border-t border-white/5 grid grid-cols-1 md:grid-cols-3 gap-2 text-[10px] font-mono">
                    <div className={cn(
                      "px-2.5 py-1.5 rounded-lg border flex items-center justify-between",
                      p2.check1_gates?.passed
                        ? "bg-emerald-950/20 border-emerald-500/30 text-emerald-300"
                        : "bg-rose-950/20 border-rose-500/30 text-rose-300"
                    )}>
                      <span className="font-bold">1. 5-Gate Audit:</span>
                      <span className="truncate ml-2">
                        {p2.check1_gates?.passed ? 'ALL 5 GATES GREEN' : `HOLD (${(p2.check1_gates?.failingCodes || []).join(', ')})`}
                      </span>
                    </div>

                    <div className={cn(
                      "px-2.5 py-1.5 rounded-lg border flex items-center justify-between",
                      p2.check2_session?.passed
                        ? "bg-emerald-950/20 border-emerald-500/30 text-emerald-300"
                        : "bg-amber-950/20 border-amber-500/30 text-amber-300"
                    )}>
                      <span className="font-bold">2. Session Window:</span>
                      <span className="truncate ml-2">{p2.check2_session?.activeWindowLabel}</span>
                    </div>

                    <div className={cn(
                      "px-2.5 py-1.5 rounded-lg border flex items-center justify-between",
                      !p2.check3_spread?.passed
                        ? "bg-rose-950/20 border-rose-500/30 text-rose-300"
                        : p2.check3_spread?.spreadHaircutRequired
                          ? "bg-amber-950/20 border-amber-500/30 text-amber-300"
                          : "bg-emerald-950/20 border-emerald-500/30 text-emerald-300"
                    )}>
                      <span className="font-bold">3. Spread vs SL:</span>
                      <span className="truncate ml-2">{p2.check3_spread?.statusLabel}</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })()}

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-6 w-6 rounded-lg bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Zap size={14} />
            </div>
            <h3 className="text-sm font-extrabold text-white">
              Active Executable Signals ({activeSignals.length}/3)
            </h3>
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            Multi-Signal Execution Deck • Max 3 Concurrent Setups
          </span>
        </div>

        {activeSignals.length > 0 ? (
          <div className={cn(
            "grid gap-4",
            activeSignals.length === 1 ? "grid-cols-1" : activeSignals.length === 2 ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1 xl:grid-cols-3"
          )}>
            {activeSignals.map((sig: any) => {
              const dir = sig.direction || 'BUY';
              const r = sig.aiReasoning || {};
              const sOrderType = r.orderType || (dir === 'BUY' ? 'BUY_LIMIT' : 'SELL_LIMIT');
              const sStatus = r.lifecycleState || r.status || 'ACTIVE';
              const sStrat = r.strategy || sig.strategyKey || 'Smart Money ICT Setup';
              const sGrade = r.signalGrade || 'A';
              const sConfluence = sig.confluenceScore ?? r.opportunityScore ?? confluenceScore;
              const sConfidence = sig.winProbability ?? Math.round((r.tradePath?.probTp1BeforeSl || 0) * 100);
              const sEntry = Number(sig.entryPrice || 0);
              const sSl = Number(sig.stopLoss || 0);
              const sTp1 = Number(sig.takeProfit1 || sig.takeProfit || 0);
              const sTp2 = Number(sig.takeProfit2 || r.takeProfit2 || sTp1);
              const sEntryZone = Array.isArray(r.entryZone) && r.entryZone.length === 2 ? r.entryZone : [sEntry, sEntry];
              const sSessionBadge = r.sessionBadge || (r.sessionOpeningPlay ? r.sessionOpeningPlay.badgeLabel : null);
              const sCatalyst = r.sessionOpeningPlay?.catalyst;
              const sPublishedAt = sig.createdAt ? new Date(sig.createdAt) : null;
              const sIsFilled = Boolean(r.isOrderFilled || sig.isFilled || (r.filledPrice && Number(r.filledPrice) > 0));
              const sFilledAt = sIsFilled && (r.filledAt || sig.filledAt) ? new Date(r.filledAt || sig.filledAt) : null;
              const sFilledPrice = sIsFilled && (r.filledPrice || sig.fillPrice) ? Number(r.filledPrice || sig.fillPrice) : null;

              const isCardSelected = displayedSignal?.id === sig.id;

              return (
                <div 
                  key={sig.id} 
                  onClick={() => setSelectedSignalId(sig.id)}
                  className={cn(
                    "p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-[#0B0F17] via-[#0F172A] to-[#0B0F17] shadow-2xl flex flex-col justify-between gap-4 transition-all cursor-pointer relative",
                    isCardSelected
                      ? "border-2 border-amber-400 ring-2 ring-amber-500/20 shadow-amber-500/10"
                      : "border border-amber-500/30 hover:border-amber-500/60"
                  )}
                >
                  <div className="flex items-start justify-between gap-2 border-b border-white/5 pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-black text-white">
                          Gold {sOrderType.replace(/_/g, ' ')}
                        </span>
                        {isCardSelected && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            ON CHART
                          </span>
                        )}
                        {sSessionBadge && sSessionBadge !== '[Institutional SMC]' && (
                          <span className={cn(
                            "px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border animate-pulse",
                            sSessionBadge.includes('Post-News')
                              ? "bg-emerald-500/25 text-emerald-300 border-emerald-500/50 shadow-sm shadow-emerald-500/20"
                              : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                          )}>
                            {sSessionBadge}
                          </span>
                        )}
                        <span className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-mono font-bold border",
                          dir === 'BUY'
                            ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                            : "bg-rose-500/20 text-rose-300 border-rose-500/40"
                        )}>
                          {dir === 'BUY' ? 'BULLISH' : 'BEARISH'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40">
                          {sStatus.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
                        <span>Strategy: <strong className="text-slate-200">{sStrat}</strong></span>
                        <span>•</span>
                        <span>Grade: <strong className="text-amber-300">{sGrade}</strong></span>
                        <span>•</span>
                        <span className="text-amber-300 font-bold">{sConfluence}/100 Confluence</span>
                        <span>•</span>
                        <span className="text-emerald-400 font-bold">{sConfidence}% Confidence</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                        {sPublishedAt && !isNaN(sPublishedAt.getTime()) && (
                          <span className="flex items-center gap-1">
                            <Clock size={10} className="text-amber-400" />
                            <span>Published: <strong className="text-slate-200">{sPublishedAt.toLocaleDateString()} {sPublishedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong></span>
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <CheckCircle2 size={10} className={sFilledAt ? "text-emerald-400" : "text-slate-500"} />
                          {sFilledAt && !isNaN(sFilledAt.getTime()) ? (
                            <span className="text-emerald-300">
                              Entry Hit: <strong>{sFilledAt.toLocaleDateString()} {sFilledAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong>
                              {sFilledPrice ? ` @ $${sFilledPrice.toFixed(2)}` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-500">Entry Hit: Pending real market fill</span>
                          )}
                        </span>
                      </div>
                      {sCatalyst && (
                        <div className="text-[10px] font-mono text-amber-400/90 mt-1 leading-snug">
                          ⚡ {sCatalyst}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleCopySpecificSignal(sig)}
                        title="Copy Parameters"
                        className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition-all cursor-pointer"
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        onClick={() => handleExecuteSpecificSignal(sig)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 text-xs font-black shadow-md shadow-amber-500/20 transition-all cursor-pointer"
                      >
                        <Zap size={13} />
                        <span>Execute</span>
                      </button>
                    </div>
                  </div>

                  {/* Pricing Grid */}
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-900/80 border border-white/5">
                      <span className="text-[9px] font-mono font-bold uppercase text-slate-400 block mb-0.5">Entry (Zone)</span>
                      <span className="text-base font-black font-mono text-white">
                        ${sEntry.toFixed(2)}
                      </span>
                      <div className="text-[9px] font-mono text-cyan-300/90 mt-0.5 truncate">
                        [${Number(sEntryZone[0]).toFixed(2)} - ${Number(sEntryZone[1]).toFixed(2)}]
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-rose-950/20 border border-rose-500/25">
                      <span className="text-[9px] font-mono font-bold uppercase text-rose-400 block mb-0.5">Stop Loss</span>
                      <span className="text-base font-black font-mono text-rose-300">
                        ${sSl.toFixed(2)}
                      </span>
                      <div className="text-[9px] font-mono text-rose-400/90 mt-0.5">
                        Risk: {Math.round(Math.abs(sEntry - sSl) * 10)} pips
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-emerald-950/20 border border-emerald-500/25">
                      <span className="text-[9px] font-mono font-bold uppercase text-emerald-400 block mb-0.5">Target 1</span>
                      <span className="text-base font-black font-mono text-emerald-300">
                        ${sTp1.toFixed(2)}
                      </span>
                      <div className="text-[9px] font-mono text-emerald-400/90 mt-0.5">
                        +{Math.round(Math.abs(sTp1 - sEntry) * 10)} pips (1:{typeof sig.riskRewardRatio === 'number' ? sig.riskRewardRatio.toFixed(1) : (sig.riskRewardRatio || '—')})
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/35">
                      <span className="text-[9px] font-mono font-bold uppercase text-emerald-300 block mb-0.5">Target 2</span>
                      <span className="text-base font-black font-mono text-emerald-200">
                        ${sTp2.toFixed(2)}
                      </span>
                      <div className="text-[9px] font-mono text-emerald-300/90 mt-0.5">
                        +{Math.round(Math.abs(sTp2 - sEntry) * 10)} pips (Runner)
                      </div>
                    </div>
                  </div>

                  {/* Phase 1 & Phase 2 Execution Protocol Footer */}
                  {(() => {
                    const isAPlus = String(sGrade).includes('A+') || (sConfluence >= 85 && sConfidence >= 65);
                    const recRiskPct = r.positionSizing?.riskPercent ?? (isAPlus ? 0.50 : 0.25);
                    const maxSlip = r.slippageGuard?.maxAllowedSlippage ?? 0.60;
                    const stopDollarsCard = Math.max(0.10, Math.abs(sEntry - sSl));
                    const slPipsCard = Math.max(1, Math.round(stopDollarsCard * 10));
                    const liveSpreadVal = Number(data?.spread ?? r.microstructure?.spread ?? 0);
                    const spreadToSlPctCard = (liveSpreadVal > 0 && stopDollarsCard > 0)
                      ? parseFloat(((liveSpreadVal / stopDollarsCard) * 100).toFixed(1))
                      : 0;
                    const haircutActiveCard = spreadToSlPctCard > 10.0;
                    const lotMultCard = haircutActiveCard ? 0.80 : 1.00;
                    const hasRealEquity = userEquity !== null && userEquity > 0;
                    const recLotsUser = hasRealEquity
                      ? Math.max(0.01, parseFloat((((userEquity * (recRiskPct / 100)) / slPipsCard) * lotMultCard).toFixed(2)))
                      : null;
                    return (
                      <div className="px-3 py-2 rounded-xl bg-black/50 border border-amber-500/20 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={cn(
                            "px-1.5 py-0.5 rounded font-bold border",
                            isAPlus
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                              : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                          )}>
                            PHASE 1 RISK: {Number(recRiskPct).toFixed(2)}% ({recLotsUser !== null
                              ? `${recLotsUser} lots • $${userEquity!.toLocaleString(undefined, { maximumFractionDigits: 0 })} ${userEquitySource === 'BROKER' ? 'Broker' : 'Wallet'}`
                              : 'Fund Wallet / Link Broker to Size'}{haircutActiveCard ? ' • -20% SPREAD HAIRCUT' : ''})
                          </span>
                          <span className="text-slate-400">
                            Spread/SL: <strong className={cn(haircutActiveCard ? "text-amber-300" : "text-emerald-300")}>{spreadToSlPctCard}%</strong>
                          </span>
                          <span className="text-slate-400">
                            Max Slip: <strong className="text-white">${Number(maxSlip).toFixed(2)}</strong>
                          </span>
                        </div>
                        <div className="text-slate-400">
                          4h Validity • <strong className="text-cyan-300">+1.2R → BE</strong> • <strong className="text-emerald-300">TP1 50%</strong> • <strong className="text-amber-300">+2R/+3R Trail</strong>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-5 rounded-2xl bg-[#0B0F17] border border-amber-500/20 text-center space-y-1">
            <span className="text-xs font-bold text-amber-400 flex items-center justify-center gap-1.5">
              <Target size={14} />
              <span>Pipeline In Vigilant Scanning Mode (Completed Candles Only)</span>
            </span>
            <p className="text-[11px] text-slate-400 max-w-xl mx-auto">
              No active executable signals at this moment. Signals are published strictly when all 5 institutional gates pass on closed candle boundaries.
            </p>
          </div>
        )}
      </div>

      {/* Engine Status & Conditional Analytical Scenarios Panel (Part B & Part F: Non-Executable Candidates) */}
      <div className="rounded-2xl bg-[#0B0F17] border border-white/10 p-5 space-y-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-lg bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <Compass size={16} />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <span>Engine Status & Conditional Analytical Scenarios</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  Dual-Scenario Engine
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Top-down scenarios evaluated continuously on completed candles. Executable signals are published only when all 5 gates confirm.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Completed-Candle Engine (5M Close Scan)</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Bullish Conditional Scenario */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-emerald-950/20 via-[#0B0F17] to-slate-900/40 border border-emerald-500/30 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ArrowUpRight size={16} className="text-emerald-400" />
                <span className="text-xs font-black text-emerald-300 uppercase tracking-wide">
                  Bullish Scenario (Demand Expansion)
                </span>
              </div>
              <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700">
                CONDITIONAL • CANDIDATE
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Liquidity sweep below {bullOb ? '15M Bullish Order Block' : 'Asian / Previous Day Low'} followed by 5M/15M CHoCH displacement and discount retest.
            </p>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/5 text-[11px] font-mono">
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-400 block uppercase">Trigger Zone {bullOb ? '(15M Order Block)' : '(Awaiting Order Block)'}</span>
                <span className="font-bold text-emerald-300">
                  {bullTriggerLow > 0 ? `$${bullTriggerLow.toFixed(2)} - $${bullTriggerHigh.toFixed(2)}` : '—'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-400 block uppercase">Invalidation</span>
                <span className="font-bold text-rose-400">
                  {bullInvalidation > 0 ? `< $${bullInvalidation.toFixed(2)}` : '—'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-400 block uppercase">Expansion Target</span>
                <span className="font-bold text-white">
                  {bullTarget > 0 ? `$${bullTarget.toFixed(2)}` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Bearish Conditional Scenario */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-rose-950/20 via-[#0B0F17] to-slate-900/40 border border-rose-500/30 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ArrowDownRight size={16} className="text-rose-400" />
                <span className="text-xs font-black text-rose-300 uppercase tracking-wide">
                  Bearish Scenario (Supply Rejection)
                </span>
              </div>
              <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700">
                CONDITIONAL • CANDIDATE
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Buy-side liquidity sweep above {bearOb ? '15M Bearish Order Block' : 'Asian / Previous Day High'} followed by closed 15M candle failure swing.
            </p>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/5 text-[11px] font-mono">
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-400 block uppercase">Trigger Zone {bearOb ? '(15M Order Block)' : '(Awaiting Order Block)'}</span>
                <span className="font-bold text-rose-300">
                  {bearTriggerLow > 0 ? `$${bearTriggerLow.toFixed(2)} - $${bearTriggerHigh.toFixed(2)}` : '—'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-400 block uppercase">Invalidation</span>
                <span className="font-bold text-rose-400">
                  {bearInvalidation > 0 ? `> $${bearInvalidation.toFixed(2)}` : '—'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-black/40 border border-white/5">
                <span className="text-[9px] text-slate-400 block uppercase">Expansion Target</span>
                <span className="font-bold text-white">
                  {bearTarget > 0 ? `$${bearTarget.toFixed(2)}` : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5 text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldCheck size={14} className="text-amber-400" />
            <span><strong>Opposing Thesis Policy:</strong> Prior thesis must formally invalidate before an opposing executable trade is approved.</span>
          </div>
          <span className="font-mono text-slate-500">Duplicate Setup Suppression: Active (1.0 ATR)</span>
        </div>
      </div>

      {/* Multi-Timeframe Structure & Institutional Liquidity Map */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-6 w-6 rounded-lg bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Layers size={14} />
            </div>
            <h3 className="text-sm font-extrabold text-white">
              Multi-Timeframe Structure & Institutional Liquidity Map
            </h3>
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            4H Macro • 1H Directional • 15M Tactical Execution
          </span>
        </div>

        {/* 3-Timeframe Concordance Pillars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* 4H Higher-Timeframe Pillar */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#0B0F17] border border-amber-500/20 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/25">
                4-Hour Macro Frame
              </span>
              <span className={cn(
                "text-xs font-bold px-2 py-0.5 rounded-full uppercase border",
                tf?.trend4h === 'BULLISH' ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30" : tf?.trend4h === 'BEARISH' ? "bg-rose-500/20 text-rose-400 border-rose-500/30" : "bg-amber-500/20 text-amber-300 border-amber-500/30"
              )}>
                {tf?.trend4h || '—'}
              </span>
            </div>
            <div className="text-xs text-slate-400 space-y-2 mt-4">
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>Displacement Size:</span>
                <span className="font-mono text-white">{tf?.displacement4hAtr ? `$${tf.displacement4hAtr.toFixed(2)}` : '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>HTF Direction:</span>
                <span className="font-bold text-slate-200">Institutional Trend Core</span>
              </div>
            </div>
          </div>

          {/* 1H Intermediary Structure */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#0B0F17] border border-amber-500/20 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/25">
                1-Hour Directional Frame
              </span>
              <span className={cn(
                "text-xs font-bold px-2 py-0.5 rounded-full uppercase border",
                tf?.trend1h === 'BULLISH' ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30" : tf?.trend1h === 'BEARISH' ? "bg-rose-500/20 text-rose-400 border-rose-500/30" : "bg-amber-500/20 text-amber-300 border-amber-500/30"
              )}>
                {tf?.trend1h || '—'}
              </span>
            </div>
            <div className="text-xs text-slate-400 space-y-2 mt-4">
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>Volume POC:</span>
                <span className="font-mono text-amber-400">{tf?.volumeProfilePoc ? `$${tf.volumeProfilePoc.toFixed(2)}` : '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>Session VWAP:</span>
                <span className="font-mono text-white">{tf?.sessionVwap ? `$${tf.sessionVwap.toFixed(2)}` : '—'}</span>
              </div>
            </div>
          </div>

          {/* 15M Tactical Execution */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#0B0F17] border border-amber-500/20 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/25">
                15-Minute Tactical Frame
              </span>
              <span className={cn(
                "text-xs font-bold px-2 py-0.5 rounded-full uppercase border",
                tf?.trend15m === 'BULLISH' ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30" : tf?.trend15m === 'BEARISH' ? "bg-rose-500/20 text-rose-400 border-rose-500/30" : "bg-amber-500/20 text-amber-300 border-amber-500/30"
              )}>
                {tf?.trend15m || '—'}
              </span>
            </div>
            <div className="text-xs text-slate-400 space-y-2 mt-4">
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>Concordance Status:</span>
                <span className="font-bold text-amber-300">{tf?.concordanceStatus ? tf.concordanceStatus.replace(/_/g, ' ') : '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>Tactical Bias:</span>
                <span className="font-bold text-slate-200">Valid for Entry Desk</span>
              </div>
            </div>
          </div>
        </div>

        {/* Structural Levels & Liquidity Map */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          {/* Session Liquidity Pools */}
          <div className="rounded-2xl bg-[#0B0F17] border border-amber-500/25 p-5 sm:p-6 shadow-2xl">
            <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
              <Target className="text-amber-400" size={16} />
              <span>Institutional Session Liquidity Pools</span>
            </h3>
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-200">Asian Session Range (Asia H/L)</div>
                  <div className="text-[11px] text-slate-500">Early liquidity baseline</div>
                </div>
                <div className="text-right font-mono text-xs">
                  <span className="text-rose-400 font-bold">{struct?.asianHigh ? `$${struct.asianHigh.toFixed(2)}` : '—'}</span>
                  <span className="text-slate-500 mx-1.5">/</span>
                  <span className="text-emerald-400 font-bold">{struct?.asianLow ? `$${struct.asianLow.toFixed(2)}` : '—'}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-200">London Session Range (London H/L)</div>
                  <div className="text-[11px] text-slate-500">Major European sweep levels</div>
                </div>
                <div className="text-right font-mono text-xs">
                  <span className="text-rose-400 font-bold">{struct?.londonHigh ? `$${struct.londonHigh.toFixed(2)}` : '—'}</span>
                  <span className="text-slate-500 mx-1.5">/</span>
                  <span className="text-emerald-400 font-bold">{struct?.londonLow ? `$${struct.londonLow.toFixed(2)}` : '—'}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-200">Previous Day Range (PDH / PDL)</div>
                  <div className="text-[11px] text-slate-500">Primary external liquidity targets</div>
                </div>
                <div className="text-right font-mono text-xs">
                  <span className="text-rose-400 font-bold">{struct?.previousDayHigh ? `$${struct.previousDayHigh.toFixed(2)}` : '—'}</span>
                  <span className="text-slate-500 mx-1.5">/</span>
                  <span className="text-emerald-400 font-bold">{struct?.previousDayLow ? `$${struct.previousDayLow.toFixed(2)}` : '—'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Unmitigated Order Blocks & Fair Value Gaps */}
          <div className="rounded-2xl bg-[#0B0F17] border border-amber-500/25 p-5 sm:p-6 shadow-2xl">
            <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
              <Compass className="text-amber-400" size={16} />
              <span>Institutional Imbalances & Order Blocks</span>
            </h3>
            <div className="space-y-3">
              {/* Real Unmitigated Order Blocks */}
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-amber-300">Unmitigated Order Blocks</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-400">15M TF</span>
                </div>
                {struct?.unmitigatedOrderBlocks && struct.unmitigatedOrderBlocks.length > 0 ? (
                  <div className="space-y-1.5 mt-2">
                    {struct.unmitigatedOrderBlocks.slice(-3).map((ob, idx) => (
                      <div key={idx} className="flex justify-between text-xs text-slate-300 font-mono">
                        <span className={ob.type === 'BULLISH' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {ob.type} OB
                        </span>
                        <span>${ob.low.toFixed(2)} – ${ob.high.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No active unmitigated order blocks in current price window.</p>
                )}
              </div>

              {/* Real Fair Value Gaps */}
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-emerald-400">Tactical Fair Value Gaps (FVG)</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400">ACTIVE</span>
                </div>
                {struct?.fairValueGaps && struct.fairValueGaps.length > 0 ? (
                  <div className="space-y-1.5 mt-2">
                    {struct.fairValueGaps.slice(-3).map((fvg, idx) => (
                      <div key={idx} className="flex justify-between text-xs text-slate-300 font-mono">
                        <span className={fvg.type === 'BULLISH' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {fvg.type} FVG
                        </span>
                        <span>${fvg.bottom.toFixed(2)} – ${fvg.top.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No active fair value gaps in current price window.</p>
                )}
              </div>

              {/* Real Volume Profile Equities */}
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-slate-200">Volume Profile Levels</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/10 text-slate-300">Session POC</span>
                </div>
                <p className="text-xs text-slate-400">
                  POC: <span className="font-mono text-white">${tf?.volumeProfilePoc?.toFixed(2) || '—'}</span> | VWAP: <span className="font-mono text-white">${tf?.sessionVwap?.toFixed(2) || '—'}</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Macro Intermarket & Structural Quick Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/20">
          <div className="text-[10px] font-bold text-slate-400 uppercase">US Dollar Index (DXY)</div>
          <div className="text-lg font-bold font-mono text-white mt-1">
            {data?.macro?.dxyPrice ? data.macro.dxyPrice.toFixed(2) : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            Trend: <span className="font-semibold text-amber-300">{data?.macro?.dxyTrend || '—'}</span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/20">
          <div className="text-[10px] font-bold text-slate-400 uppercase">US 10-Year Yield</div>
          <div className="text-lg font-bold font-mono text-white mt-1">
            {data?.macro?.us10yYield ? `${data.macro.us10yYield.toFixed(2)}%` : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            Safe Haven: <span className="font-semibold text-emerald-400">{data?.macro?.safeHavenDemandScore !== undefined ? `${data.macro.safeHavenDemandScore}/100` : '—'}</span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/20">
          <div className="text-[10px] font-bold text-slate-400 uppercase">ForexFactory Event Shield</div>
          <div className={cn(
            "text-lg font-bold mt-1 flex items-center gap-1.5",
            data?.macro?.forexFactoryGate === 'CLEAR'
              ? "text-emerald-400"
              : (data?.macro?.forexFactoryGate === 'BLACKOUT_ACTIVE' || data?.macro?.forexFactoryGate === 'FEED_OFFLINE')
              ? "text-rose-400"
              : "text-amber-400"
          )}>
            <ShieldCheck size={18} />
            {data?.macro?.forexFactoryGate ? data.macro.forexFactoryGate.replace(/_/g, ' ') : 'VERIFYING'}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            {data?.macro?.forexFactoryGate === 'FEED_OFFLINE'
              ? 'Calendar feed offline — fail-closed halt active'
              : data?.macro?.nextHighImpactEvent
              ? (
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-white">
                    {new Date(data.macro.nextHighImpactEvent.timeUtc).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className={data.macro.nextHighImpactEvent.minutesRemaining <= 15 ? 'text-rose-400 font-bold' : 'text-amber-300'}>
                    {data.macro.nextHighImpactEvent.minutesRemaining > 0
                      ? `in ${data.macro.nextHighImpactEvent.minutesRemaining}m`
                      : data.macro.nextHighImpactEvent.minutesRemaining === 0
                      ? 'Releasing now'
                      : `${Math.abs(data.macro.nextHighImpactEvent.minutesRemaining)}m ago`}
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className="text-slate-300 truncate max-w-[180px]" title={data.macro.nextHighImpactEvent.title}>
                    {data.macro.nextHighImpactEvent.title}
                  </span>
                </span>
              )
              : data?.macro?.forexFactoryGate === 'CLEAR'
              ? 'No immediate high impact event'
              : 'Calendar shield active'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#0B0F17] border border-amber-500/20">
          <div className="text-[10px] font-bold text-slate-400 uppercase">4H/1H/15M Concordance</div>
          <div className="text-lg font-bold text-amber-300 mt-1">
            {data?.multiTf?.concordanceStatus?.replace(/_/g, ' ') || '—'}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            POC: <span className="font-mono text-white">{data?.multiTf?.volumeProfilePoc ? `$${data.multiTf.volumeProfilePoc.toFixed(2)}` : '—'}</span>
          </div>
        </div>
      </div>

      {/* Quick Trade Execution Modal Pre-Filled With Gold Setup */}
      <QuickTradeWidget
        isOpen={isTradeModalOpen}
        onClose={() => {
          setIsTradeModalOpen(false);
          setTradeModalSignal(null);
        }}
        defaultSymbol="GOLD"
        defaultDirection={((tradeModalSignal?.direction || activeDirection) === 'SELL' ? 'SELL' : 'BUY') as any}
        aiSignal={{
          entry: tradeModalSignal?.entryPrice || preferredEntry,
          stopLoss: tradeModalSignal?.stopLoss || stopLoss,
          tp1: tradeModalSignal?.takeProfit1 || tradeModalSignal?.takeProfit || tp1,
          tp2: tradeModalSignal?.takeProfit2 || (tradeModalSignal?.aiReasoning as any)?.takeProfit2 || tp2,
          direction: ((tradeModalSignal?.direction || activeDirection) === 'SELL' ? 'SELL' : 'BUY') as any,
          orderType: (tradeModalSignal?.aiReasoning as any)?.orderType || orderType,
          riskPercent: (tradeModalSignal?.aiReasoning as any)?.positionSizing?.riskPercent ?? (data?.riskPlan as any)?.riskPercent ?? 0.25,
          strategy: (tradeModalSignal?.aiReasoning as any)?.strategy || data?.entryPlan?.selectedStrategy || 'Institutional Gold Confluence',
          confidence: tradeModalSignal?.winProbability || confidenceScore
        }}
      />
    </div>
  );
}
