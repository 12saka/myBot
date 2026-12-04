'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  ShieldAlert, 
  Activity, 
  DollarSign, 
  Percent, 
  RefreshCw,
  AlertTriangle,
  Scale,
  ShieldCheck
} from 'lucide-react';
import { GoldHeaderNav } from '@/components/gold/GoldHeaderNav';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { GoldRiskParameters } from '@trademind/shared';

interface RiskResponse {
  symbol: string;
  currentPrice: number;
  riskPlan: GoldRiskParameters & {
    riskPercent?: number;
    riskTierLabel?: string;
    maxSlippageDollars?: number;
    dailyLossCapPercent?: number;
  };
  phase1Validation?: {
    phase: string;
    completedTrades: number;
    targetTrades: number;
    wins: number;
    losses: number;
    breakevens: number;
    winRatePct: number | null;
    netRealizedR: number;
    targetNetR: number;
    targetWinRatePct: number;
    scaleUpUnlocked: boolean;
    tierARiskPercent: number;
    tierAPlusRiskPercent: number;
    maxSlippageDollars: number;
    orderValidityHours: number;
    dailyLossCapPercent: number;
    dailyLossCapR: number;
    todayNetR: number;
    todayFullLosses: number;
    maxDailyFullLosses: number;
    dailyCapTriggered: boolean;
  };
  activeSignal: any;
}

export default function GoldRiskPage() {
  const [data, setData] = useState<RiskResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dynamic Position Sizing Calculator state (Hydrated from real connected broker equity or live wallet balance)
  const [accountEquity, setAccountEquity] = useState<number>(0);
  const [liveSyncedEquity, setLiveSyncedEquity] = useState<number | null>(null);
  const [equitySource, setEquitySource] = useState<'BROKER' | 'WALLET' | 'MANUAL'>('MANUAL');
  const [equityManuallyEdited, setEquityManuallyEdited] = useState<boolean>(false);
  const [riskPercent, setRiskPercent] = useState<number>(0.25);
  const [customBrokerSpread, setCustomBrokerSpread] = useState<string>('');

  const fetchUserLiveEquity = async () => {
    try {
      const [brokerRes, walletRes] = await Promise.allSettled([
        apiFetch<any>('/api/v2/brokers/accounts'),
        apiFetch<any>('/api/v2/wallet')
      ]);
      const brokerEq = brokerRes.status === 'fulfilled' ? Number(brokerRes.value?.summary?.totalEquity || 0) : 0;
      const walletBal = walletRes.status === 'fulfilled' ? Number(walletRes.value?.balance || 0) : 0;
      if (brokerEq > 0) {
        setLiveSyncedEquity(brokerEq);
        if (!equityManuallyEdited) {
          setAccountEquity(brokerEq);
          setEquitySource('BROKER');
        }
      } else if (walletBal > 0) {
        setLiveSyncedEquity(walletBal);
        if (!equityManuallyEdited) {
          setAccountEquity(walletBal);
          setEquitySource('WALLET');
        }
      } else {
        setLiveSyncedEquity(0);
      }
    } catch {
      setLiveSyncedEquity(null);
    }
  };

  const fetchData = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch<RiskResponse>('/api/v2/signals/gold/risk');
      setData(res);
      setError(null);
      if (res?.riskPlan?.riskPercent && !isManual) {
        setRiskPercent(res.riskPlan.riskPercent);
      }
      if (res?.riskPlan?.spread && !customBrokerSpread) {
        setCustomBrokerSpread(res.riskPlan.spread.toFixed(2));
      }
    } catch (e: any) {
      console.error('[GoldRisk] error:', e);
      setError(e?.message || 'Unable to sync live Gold risk parameters');
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
    fetchUserLiveEquity();
    const interval = setInterval(() => fetchData(), 15000);
    return () => clearInterval(interval);
  }, []);

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <div className="h-12 w-12 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <p className="text-sm font-semibold text-slate-400">Loading Quantitative Risk & Position Sizing Desk...</p>
      </div>
    );
  }

  const p = data?.currentPrice || 0;
  const risk = data?.riskPlan;
  const slDistPips = (risk?.stopDistancePips && risk.stopDistancePips > 0)
    ? risk.stopDistancePips
    : (risk?.exactStopLoss && risk.exactStopLoss > 0 && p > 0 ? Math.round(Math.abs(p - risk.exactStopLoss) * 10) : 0);
  const slDistDollars = slDistPips / 10;
  const effectiveBrokerSpread = customBrokerSpread !== '' ? (Number(customBrokerSpread) || 0) : (risk?.spread || 0);
  const spreadToSlRatioPct = (slDistDollars > 0 && effectiveBrokerSpread > 0)
    ? parseFloat(((effectiveBrokerSpread / slDistDollars) * 100).toFixed(1))
    : 0;
  const isSpreadHaircutActive = spreadToSlRatioPct > 10.0;
  const spreadLotMultiplier = isSpreadHaircutActive ? 0.80 : 1.00;
  const riskDollarAmount = (accountEquity * riskPercent) / 100;
  // Gold 1 standard lot = 100 oz. $1 price move per lot = $100. 1 pip (0.10) = $10 per lot.
  // Phase 2 Rule: If broker spread > 10% of Stop Loss distance, reduce lot size by 20% (0.80x multiplier).
  const rawLots = slDistPips > 0 ? (riskDollarAmount / slDistPips) : 0;
  const calculatedLots = slDistPips > 0 ? Math.max(0.01, parseFloat((rawLots * spreadLotMultiplier).toFixed(2))) : 0;

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-2 sm:px-4 py-4">
      <GoldHeaderNav currentPrice={p} spread={risk?.spread} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
            <ShieldAlert className="text-amber-400 shrink-0" size={22} />
            Institutional Risk & Execution Controls
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Strict monetary risk budgeting, dynamic lot-sizing calculator, and spread execution guards.
          </p>
        </div>
        <button
          onClick={() => fetchData(true)}
          disabled={refreshing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 border border-white/10 transition-all cursor-pointer shrink-0"
        >
          <RefreshCw size={12} className={cn(refreshing && "animate-spin")} />
          {refreshing ? 'Syncing...' : 'Live Sync'}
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

      {/* Dynamic Sizing Desk & Risk Bounds */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Dynamic Position Sizer */}
        <div className="p-6 rounded-2xl bg-[#0B0F17] border border-amber-500/25 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Scale className="text-amber-400" size={18} />
              Dynamic Lot Sizing Simulator
            </h3>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
              100 OZ CONTRACT
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-400 uppercase">Account Equity (USD)</label>
                <span className={cn(
                  "text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border",
                  equitySource === 'BROKER'
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                    : equitySource === 'WALLET'
                      ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/30"
                      : "bg-slate-800 text-slate-400 border-slate-700"
                )}>
                  {equitySource === 'BROKER' ? 'LIVE BROKER EQUITY' : equitySource === 'WALLET' ? 'LIVE WALLET BALANCE' : 'MANUAL / UNFUNDED'}
                </span>
              </div>
              <input
                type="number"
                value={accountEquity}
                onChange={(e) => {
                  setEquityManuallyEdited(true);
                  setEquitySource('MANUAL');
                  setAccountEquity(Number(e.target.value) || 0);
                }}
                placeholder="0.00"
                className="w-full mt-1.5 px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-white font-mono font-bold text-sm focus:outline-none focus:border-amber-500/50"
              />
              {equityManuallyEdited && liveSyncedEquity !== null && liveSyncedEquity > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setEquityManuallyEdited(false);
                    setAccountEquity(liveSyncedEquity);
                    fetchUserLiveEquity();
                  }}
                  className="mt-1.5 text-[10px] font-mono text-amber-400 hover:text-amber-300 underline cursor-pointer"
                >
                  Reset to live balance (${liveSyncedEquity.toLocaleString()})
                </button>
              )}
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase">Risk Budget (%)</label>
              <input
                type="number"
                step="0.25"
                value={riskPercent}
                onChange={(e) => setRiskPercent(Number(e.target.value) || 0)}
                className="w-full mt-1.5 px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-white font-mono font-bold text-sm focus:outline-none focus:border-amber-500/50"
              />
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <button
                  type="button"
                  onClick={() => setRiskPercent(0.25)}
                  className={cn(
                    "px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all cursor-pointer",
                    riskPercent === 0.25
                      ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                      : "bg-white/5 text-slate-400 border-white/10 hover:text-white"
                  )}
                >
                  Phase 1 Grade A (0.25%)
                </button>
                <button
                  type="button"
                  onClick={() => setRiskPercent(0.50)}
                  className={cn(
                    "px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all cursor-pointer",
                    riskPercent === 0.50
                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                      : "bg-white/5 text-slate-400 border-white/10 hover:text-white"
                  )}
                >
                  Phase 1 Grade A+ (0.50%)
                </button>
                <button
                  type="button"
                  onClick={() => setRiskPercent(1.0)}
                  className={cn(
                    "px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all cursor-pointer",
                    riskPercent === 1.0
                      ? "bg-purple-500/20 text-purple-300 border-purple-500/40"
                      : "bg-white/5 text-slate-400 border-white/10 hover:text-white"
                  )}
                >
                  Full Scale (1.00%)
                </button>
              </div>
            </div>
          </div>

          {/* Phase 2 Broker Spread vs. Stop Loss Ratio Check */}
          <div className="p-3.5 rounded-xl bg-black/50 border border-white/10 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="text-[11px] font-bold text-slate-300 uppercase block">
                  Phase 2 Broker Spread Check ($ / oz)
                </label>
                <span className="text-[10px] text-slate-400">
                  If broker spread &gt; 10% of Stop Loss distance, lot size is automatically reduced by 20%.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.05"
                  value={customBrokerSpread}
                  onChange={(e) => setCustomBrokerSpread(e.target.value)}
                  placeholder="0.25"
                  className="w-24 px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/15 text-white font-mono font-bold text-xs text-right focus:outline-none focus:border-amber-500/50"
                />
                <span className={cn(
                  "px-2 py-1 rounded-lg text-[10px] font-mono font-bold border",
                  isSpreadHaircutActive
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                    : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                )}>
                  {spreadToSlRatioPct}% of SL {isSpreadHaircutActive ? '(-20% HAIRCUT)' : '(100% SIZE)'}
                </span>
              </div>
            </div>
          </div>

          {/* Sizing Outputs */}
          <div className="p-4 rounded-xl bg-black/40 border border-amber-500/20 grid grid-cols-3 gap-3 text-center">
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-400">Allowed Risk ($)</div>
              <div className="text-base font-black font-mono text-rose-400 mt-1">
                ${(riskDollarAmount * spreadLotMultiplier).toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-400">SL Distance</div>
              <div className="text-base font-black font-mono text-white mt-1">
                {slDistPips} pips (${slDistDollars.toFixed(2)})
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-400">
                Recommended Size {isSpreadHaircutActive ? '(-20%)' : ''}
              </div>
              <div className="text-base font-black font-mono text-amber-400 mt-1">
                {calculatedLots} lots
              </div>
            </div>
          </div>
        </div>

        {/* Trade Risk Bounds & Trailing Breakeven Monitor */}
        <div className="p-6 rounded-2xl bg-[#0B0F17] border border-amber-500/25 shadow-2xl space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <ShieldCheck className="text-emerald-400" size={18} />
            Execution Parameters & Breakeven Monitor
          </h3>

          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-200">Trailing Stop to Breakeven (+1.2R Shield & TP1 Auto-Shift)</div>
                <div className="text-[11px] text-slate-500">Locks trade at entry once +1.2R MFE reached; trails +1R at +2R, +2R at +3R</div>
              </div>
              <span className={cn(
                "px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase",
                risk?.trailingStopBeActive ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" : "bg-white/5 text-slate-400"
              )}>
                {risk?.trailingStopBeActive ? 'ACTIVE (BE LOCKED)' : 'ARMED'}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-200">Phase 1 Daily Loss Cap (-1.0% Equity / -2.0R)</div>
                <div className="text-[11px] text-slate-500">Hard daily stop at -1.0% drawdown or max 2 full stop-outs</div>
              </div>
              <div className="text-right font-mono text-xs font-bold">
                <span className={cn(data?.phase1Validation?.dailyCapTriggered ? "text-rose-400" : "text-emerald-400")}>
                  {data?.phase1Validation ? `${data.phase1Validation.todayNetR >= 0 ? '+' : ''}${data.phase1Validation.todayNetR.toFixed(2)}R (${data.phase1Validation.todayFullLosses}/2 Losses)` : '0.00R (0/2 Losses)'}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-200">Spread & Max Slippage Guard</div>
                <div className="text-[11px] text-slate-500">Max spread: $0.60 • Max adverse entry slippage: $0.60 (6 pips)</div>
              </div>
              <div className="text-right font-mono text-xs font-bold">
                <span className="text-emerald-400">{risk?.spread !== undefined ? `$${risk.spread.toFixed(2)}` : '—'}</span> / $0.60
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-200">Calculated Expected Value (EV)</div>
                <div className="text-[11px] text-slate-500">Long-term mathematical edge per execution</div>
              </div>
              <span className="text-sm font-black font-mono text-amber-300">
                {risk?.expectedValueR !== undefined ? `+${risk.expectedValueR.toFixed(2)}R` : '—'}
              </span>
            </div>

            {(data as any)?.phase3ScaleUp && (() => {
              const p3 = (data as any).phase3ScaleUp;
              return (
                <div className="p-3.5 rounded-xl bg-black/40 border border-amber-500/20 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">Phase 3 Scale-Up Gate ({p3.completedTrades}/{p3.targetTrades} Trades)</span>
                    <span className={cn(
                      "px-2 py-0.5 rounded text-[10px] font-mono font-bold",
                      p3.scaleUpUnlocked ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                    )}>
                      {p3.scaleUpUnlocked ? 'FULL SCALE UNLOCKED' : 'PHASE 1 HALF-RISK'}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 flex flex-wrap items-center gap-2">
                    <span>Win Rate: <strong className="text-emerald-300">{p3.gate1_winRate?.actualWinRatePct ?? '—'}%</strong> (≥55%)</span>
                    <span>•</span>
                    <span>Net R: <strong className="text-amber-300">{p3.gate2_netPnl?.netRealizedR >= 0 ? `+${p3.gate2_netPnl?.netRealizedR}R` : `${p3.gate2_netPnl?.netRealizedR}R`}</strong> (≥+4.0R)</span>
                    <span>•</span>
                    <span>Calib Err: <strong className="text-cyan-300">{p3.gate3_calibration?.calibrationErrorPct !== null ? `${p3.gate3_calibration?.calibrationErrorPct}%` : '—'}</strong> (≤±8%)</span>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}
