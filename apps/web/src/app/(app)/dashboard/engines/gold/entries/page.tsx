'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  Target, 
  Activity, 
  ShieldCheck, 
  AlertCircle, 
  RefreshCw,
  Zap,
  ArrowRight,
  CheckCircle2,
  Clock,
  Layers
} from 'lucide-react';
import { GoldHeaderNav } from '@/components/gold/GoldHeaderNav';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { GoldEntryIntelligence, GoldGateAudit, FinalValidationChecklist } from '@trademind/shared';

interface EntriesResponse {
  symbol: string;
  currentPrice: number;
  activeSignal?: any | null;
  activeSignals?: any[];
  entryPlan: GoldEntryIntelligence & {
    selectedEntryMethod?: string;
    evaluatedSmcOptions?: any[];
  };
  evaluatedSmcOptions?: any[];
  selectedEntryMethod?: string;
  gateAudit: GoldGateAudit[];
  marketRegime: string;
  phase1Validation?: any;
  phase2DeskCheck?: {
    allChecksCleared: boolean;
    check1_gates: { passed: boolean; failingCodes: string[]; detail: string };
    check2_session: {
      passed: boolean;
      inLondonKillzone: boolean;
      inNyKillzone: boolean;
      inPrimeKillzone: boolean;
      isAPlusOverride: boolean;
      activeWindowLabel: string;
      utcTime: string;
      detail: string;
    };
    check3_spread: {
      passed: boolean;
      spread: number;
      maxSpreadAllowed: number;
      stopDistanceDollars: number;
      spreadToStopPct: number;
      maxNormalRatioPct: number;
      spreadHaircutRequired: boolean;
      lotSizeMultiplier: number;
      statusLabel: string;
    };
  };
  finalValidationChecklist?: FinalValidationChecklist;
}

export default function GoldEntriesPage() {
  const [data, setData] = useState<EntriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch<EntriesResponse>('/api/v2/signals/gold/entries');
      setData(res);
      setError(null);
    } catch (e: any) {
      console.error('[GoldEntries] error:', e);
      setError(e?.message || 'Unable to sync live Gold entry telemetry');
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
        <p className="text-sm font-semibold text-slate-400">Loading Entry Intelligence & Strategy Selector...</p>
      </div>
    );
  }

  const p = data?.currentPrice || 0;
  const plan = data?.entryPlan;
  const isActionable = plan?.orderType !== 'WAIT';

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-2 sm:px-4 py-4">
      <GoldHeaderNav currentPrice={p} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
            <Target className="text-amber-400 shrink-0" size={22} />
            Institutional Entry Intelligence Desk
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Active Strategy Selection (Sweep + CHoCH, BOS Pullback, Range Reclaim) and entry confirmation filters.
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
            <AlertCircle size={15} className="text-rose-400 shrink-0" />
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

      {/* Synced Active Signal Banner (Connects Overview's Live Published Signal with this Diagnostic Desk) */}
      {(() => {
        const syncedSig = data?.activeSignal || (Array.isArray(data?.activeSignals) ? data.activeSignals[0] : null);
        if (!syncedSig) {
          return (
            <div className="p-4 rounded-2xl bg-slate-900/70 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-300">
                <ShieldCheck size={15} className="text-amber-400 shrink-0" />
                <span><strong>Synced with Overview:</strong> No published active Gold signal right now. The strategy selector & 5-Gate audit below show live qualification criteria for the next setup.</span>
              </div>
              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono text-[10px]">LIVE SCAN: {plan?.orderType || 'WAIT'}</span>
            </div>
          );
        }
        const sr = syncedSig.aiReasoning || {};
        const sDir = syncedSig.direction || 'BUY';
        const sStatus = sr.lifecycleState || sr.status || 'ACTIVE';
        const sPub = syncedSig.createdAt ? new Date(syncedSig.createdAt) : null;
        const sFilled = Boolean(sr.isOrderFilled || (sr.filledPrice && Number(sr.filledPrice) > 0));
        const sHit = sFilled && sr.filledAt ? new Date(sr.filledAt) : null;
        return (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  Synced with Overview
                </span>
                <span className={cn(
                  "text-[10px] font-mono font-bold px-2 py-0.5 rounded border",
                  sDir === 'BUY' ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" : "bg-rose-500/20 text-rose-300 border-rose-500/40"
                )}>
                  {sDir} {(sr.orderType || '').replace(/_/g, ' ')}
                </span>
                <span className="text-[10px] font-mono text-purple-300 bg-purple-500/20 px-2 py-0.5 rounded border border-purple-500/30">
                  {String(sStatus).replace(/_/g, ' ')}
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Entry: <strong className="text-white">${Number(syncedSig.entryPrice || 0).toFixed(2)}</strong></span>
                <span>SL: <strong className="text-rose-400">${Number(syncedSig.stopLoss || 0).toFixed(2)}</strong></span>
                <span>TP1: <strong className="text-emerald-400">${Number(syncedSig.takeProfit1 || 0).toFixed(2)}</strong></span>
                {sPub && !isNaN(sPub.getTime()) && (
                  <span className="text-slate-400">Published: <strong className="text-slate-200">{sPub.toLocaleDateString()} {sPub.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong></span>
                )}
                {sHit && !isNaN(sHit.getTime()) ? (
                  <span className="text-emerald-300">Entry Hit: <strong>{sHit.toLocaleDateString()} {sHit.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong></span>
                ) : (
                  <span className="text-slate-400">Entry Hit: Pending</span>
                )}
              </div>
            </div>
            <div className="text-[10px] text-slate-400 sm:text-right max-w-xs">
              Panels below show live real-time diagnostics for <strong className="text-slate-200">new</strong> setups on the current candle.
            </div>
          </div>
        );
      })()}

      {/* Strategy Selector Status */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Strategy 1: LTF Sniper FVG */}
        <div className={cn(
          "p-5 rounded-2xl border shadow-xl transition-all",
          ((plan?.selectedStrategy as string) === 'LTF_SNIPER_FVG' || data?.selectedEntryMethod === 'LTF_SNIPER_FVG')
            ? "bg-amber-500/10 border-amber-500/40 text-amber-200"
            : "bg-[#0B0F17] border-white/5 text-slate-400"
        )}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase">LTF Sniper FVG (M15→M5→M1)</span>
            {((plan?.selectedStrategy as string) === 'LTF_SNIPER_FVG' || data?.selectedEntryMethod === 'LTF_SNIPER_FVG') && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                ACTIVE
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed opacity-80">
            Waits for price inside M15 zone, requires M5 rejection sweep + M1 CHoCH displacement & FVG with 25–50 pip sniper SL.
          </p>
        </div>

        {/* Strategy 2: Sweep + CHoCH Reversal */}
        <div className={cn(
          "p-5 rounded-2xl border shadow-xl transition-all",
          plan?.selectedStrategy === 'SWEEP_CHOCH_REVERSAL'
            ? "bg-amber-500/10 border-amber-500/40 text-amber-200"
            : "bg-[#0B0F17] border-white/5 text-slate-400"
        )}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase">Sweep + CHoCH Reversal</span>
            {plan?.selectedStrategy === 'SWEEP_CHOCH_REVERSAL' && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                ACTIVE
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed opacity-80">
            Fades false breakouts beyond Asian/London highs and confirms against 5M change of character.
          </p>
        </div>

        {/* Strategy 3: BOS Pullback Continuation */}
        <div className={cn(
          "p-5 rounded-2xl border shadow-xl transition-all",
          plan?.selectedStrategy === 'BOS_PULLBACK_CONTINUATION'
            ? "bg-amber-500/10 border-amber-500/40 text-amber-200"
            : "bg-[#0B0F17] border-white/5 text-slate-400"
        )}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase">BOS Pullback Continuation</span>
            {plan?.selectedStrategy === 'BOS_PULLBACK_CONTINUATION' && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                ACTIVE
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed opacity-80">
            Enters retests of unmitigated 15M Order Blocks & FVG 50% CE following confirmed 1H structural breaks.
          </p>
        </div>

        {/* Strategy 4: Range Deviation / Reclaim */}
        <div className={cn(
          "p-5 rounded-2xl border shadow-xl transition-all",
          plan?.selectedStrategy === 'RANGE_DEVIATION_RECLAIM'
            ? "bg-amber-500/10 border-amber-500/40 text-amber-200"
            : "bg-[#0B0F17] border-white/5 text-slate-400"
        )}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase">Range Deviation & Reclaim</span>
            {plan?.selectedStrategy === 'RANGE_DEVIATION_RECLAIM' && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                ACTIVE
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed opacity-80">
            Exploits equilibrium deviations during low ADX compression periods returning inside the Value Area.
          </p>
        </div>
      </div>

      {/* Phase 4: Modular SMC Entry Probability & EV Matrix */}
      {((data?.evaluatedSmcOptions && data.evaluatedSmcOptions.length > 0) || (plan?.evaluatedSmcOptions && plan.evaluatedSmcOptions.length > 0)) && (
        <div className="rounded-2xl bg-[#0B0F17] border border-amber-500/25 p-6 shadow-2xl space-y-4">
          <div className="flex items-center justify-between border-b border-white/5 pb-3">
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Layers size={18} className="text-amber-400" />
                <span>Modular SMC Entry Methodology Evaluation (Net Risk-Adjusted EV)</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Live quantitative evaluation comparing LTF Sniper FVG, FVG 50% Consequent Encroachment, and Order Block Proximal Boundary.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] font-mono font-bold text-amber-300">
              Selected: {data?.selectedEntryMethod || plan?.selectedEntryMethod || 'FVG_CE_50'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-black/40 text-[10px] font-bold text-slate-400 uppercase border-b border-white/5">
                <tr>
                  <th className="py-2.5 px-3">Method</th>
                  <th className="py-2.5 px-3">Entry</th>
                  <th className="py-2.5 px-3">Stop Loss (Pips)</th>
                  <th className="py-2.5 px-3">R:R (TP1)</th>
                  <th className="py-2.5 px-3">P(Zone Holds)</th>
                  <th className="py-2.5 px-3">P(TP1)</th>
                  <th className="py-2.5 px-3">Exp. MFE / MAE</th>
                  <th className="py-2.5 px-3 text-right">Net EV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 font-mono">
                {(data?.evaluatedSmcOptions || plan?.evaluatedSmcOptions || []).map((opt: any, i: number) => {
                  const isSel = opt.method === (data?.selectedEntryMethod || plan?.selectedEntryMethod);
                  return (
                    <tr key={i} className={cn("transition-colors", isSel ? "bg-amber-500/10" : "hover:bg-white/5")}>
                      <td className="py-3 px-3 font-bold text-white flex items-center gap-2">
                        <span>{opt.method}</span>
                        {isSel && <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">OPTIMAL</span>}
                      </td>
                      <td className="py-3 px-3 text-slate-200">${Number(opt.entryPrice || 0).toFixed(2)}</td>
                      <td className="py-3 px-3 text-rose-300">${Number(opt.stopLoss || 0).toFixed(2)} ({opt.slPips}p)</td>
                      <td className="py-3 px-3 text-amber-300">1:{opt.rrRatio}</td>
                      <td className="py-3 px-3 text-slate-300">{Math.round((opt.pZoneHolds || 0) * 100)}%</td>
                      <td className="py-3 px-3 text-emerald-400 font-bold">{Math.round((opt.pTp1BeforeSl || 0) * 100)}%</td>
                      <td className="py-3 px-3 text-slate-300">
                        {opt.expectedMfeR != null ? `+${opt.expectedMfeR}R` : '—'} / {opt.expectedMaeR != null ? `${opt.expectedMaeR}R` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-black text-emerald-400">
                        {opt.netEvR >= 0 ? `+${opt.netEvR}R` : `${opt.netEvR}R`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Primary Entry Zone & Orders Setup */}
      {data?.phase2DeskCheck && (() => {
        const p2 = data.phase2DeskCheck;
        return (
          <div className="rounded-2xl bg-[#0B0F17] border border-amber-500/30 p-5 shadow-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck size={18} className={p2.allChecksCleared ? "text-emerald-400" : "text-amber-400"} />
                <div>
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span>Phase 2: 10-Second Pre-Trade Desk Check</span>
                    <span className={cn(
                      "px-2 py-0.5 rounded text-[10px] font-mono font-bold border",
                      p2.allChecksCleared
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                        : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                    )}>
                      {p2.allChecksCleared ? 'DESK CHECK CLEARED FOR EXECUTION' : 'PRE-TRADE HOLD / VERIFY'}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Mandatory 3-point execution verification before placing any limit or market order on XAUUSD.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                Clock: <strong className="text-white">{p2.check2_session?.utcTime}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className={cn(
                "p-3.5 rounded-xl border space-y-1",
                p2.check1_gates.passed
                  ? "bg-emerald-950/15 border-emerald-500/25"
                  : "bg-rose-950/20 border-rose-500/30"
              )}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">1. All 5 Gates Green</span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-mono font-bold",
                    p2.check1_gates.passed ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                  )}>
                    {p2.check1_gates.passed ? 'PASSED' : 'HOLD'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 font-mono leading-relaxed">{p2.check1_gates.detail}</p>
              </div>

              <div className={cn(
                "p-3.5 rounded-xl border space-y-1",
                p2.check2_session.passed
                  ? "bg-emerald-950/15 border-emerald-500/25"
                  : "bg-amber-950/20 border-amber-500/30"
              )}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">2. Session Killzone Check</span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-mono font-bold",
                    p2.check2_session.passed ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                  )}>
                    {p2.check2_session.inPrimeKillzone ? 'KILLZONE' : p2.check2_session.isAPlusOverride ? 'A+ OVERRIDE' : 'OFF-HOURS'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 font-mono leading-relaxed">{p2.check2_session.detail}</p>
              </div>

              <div className={cn(
                "p-3.5 rounded-xl border space-y-1",
                !p2.check3_spread.passed
                  ? "bg-rose-950/20 border-rose-500/30"
                  : p2.check3_spread.spreadHaircutRequired
                    ? "bg-amber-950/20 border-amber-500/30"
                    : "bg-emerald-950/15 border-emerald-500/25"
              )}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">3. Broker Spread vs. Stop</span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-mono font-bold",
                    !p2.check3_spread.passed
                      ? "bg-rose-500/20 text-rose-300"
                      : p2.check3_spread.spreadHaircutRequired
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-emerald-500/20 text-emerald-300"
                  )}>
                    {p2.check3_spread.spreadHaircutRequired ? '-20% HAIRCUT' : p2.check3_spread.passed ? '100% SIZE' : 'BLOCKED'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 font-mono leading-relaxed">
                  Spread ${Number(p2.check3_spread.spread).toFixed(2)} vs SL ${Number(p2.check3_spread.stopDistanceDollars).toFixed(2)} ({p2.check3_spread.spreadToStopPct}% of SL). {p2.check3_spread.statusLabel}
                </p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Primary Entry Zone & Orders Setup */}
      <div className="rounded-2xl bg-[#0B0F17] border border-amber-500/25 p-6 shadow-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-white/5">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-amber-400">Order Execution Recommendation</div>
            <div className="text-2xl font-black text-white mt-1 flex items-center gap-2">
              <span className={cn(
                "px-3 py-1 rounded-xl text-sm font-bold uppercase border",
                plan?.orderType.includes('BUY') ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30" :
                plan?.orderType.includes('SELL') ? "bg-rose-500/20 text-rose-400 border-rose-500/30" :
                "bg-amber-500/20 text-amber-300 border-amber-500/30"
              )}>
                {plan?.orderType.replace(/_/g, ' ') || 'WAIT'}
              </span>
              <span className="font-mono text-xl text-slate-300">
                {plan?.preferredEntry && plan.preferredEntry > 0 ? `@ $${plan.preferredEntry.toFixed(2)}` : 'Awaiting Confirmed Zone'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-4 py-2 rounded-xl bg-black/40 border border-white/5 text-right">
              <div className="text-[10px] uppercase font-bold text-slate-400">Distance to Entry</div>
              <div className="text-sm font-black font-mono text-amber-400">
                {plan?.currentDistancePips || 0} pips
              </div>
            </div>
          </div>
        </div>

        {/* Confluence Factors */}
        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300 mb-3">
            Institutional Confluence Factors
          </h3>
          <div className="space-y-2.5">
            {(plan?.entryConditions || []).map((cond, idx) => (
              <div 
                key={idx}
                className="p-3.5 rounded-xl bg-black/40 border border-amber-500/15 flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <CheckCircle2 size={16} className="text-emerald-400 flex-shrink-0" />
                  <span className="text-xs font-bold text-slate-200">{cond.detail}</span>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 uppercase">
                  {cond.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Stage 7: Mandatory Final Validation Checklist (11 Institutional Quality Gates) */}
      <div className="rounded-2xl bg-[#0B0F17] border border-amber-500/25 p-6 shadow-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={20} className={data?.finalValidationChecklist?.allPassed ? "text-emerald-400" : "text-amber-400"} />
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <span>Stage 7: Mandatory Final Validation Checklist</span>
                <span className={cn(
                  "px-2 py-0.5 rounded text-[10px] font-mono font-bold border",
                  data?.finalValidationChecklist?.allPassed
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                    : "bg-amber-500/20 text-amber-300 border-amber-500/30"
                )}>
                  {data?.finalValidationChecklist?.allPassed ? 'ALL 11 CRITERIA PASSED' : 'STRICT FAIL-CLOSED FILTER ACTIVE'}
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                11 mandatory pre-execution criteria evaluated for every candidate signal before publishing or order placement.
              </p>
            </div>
          </div>
        </div>

        {data?.finalValidationChecklist && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {[
              { label: 'Data Freshness (< 30m)', passed: data.finalValidationChecklist.dataIsFresh },
              { label: 'Setup Integrity & Trigger', passed: data.finalValidationChecklist.setupStillValid },
              { label: 'Entry Not Missed (< 0.5R)', passed: data.finalValidationChecklist.entryNotMissed },
              { label: 'Structural Stop Loss', passed: data.finalValidationChecklist.stopIsStructural },
              { label: 'Realistic S/R Targets', passed: data.finalValidationChecklist.targetsRealistic },
              { label: 'Acceptable R:R & EV', passed: data.finalValidationChecklist.rrAcceptable },
              { label: 'News Risk & Blackout Free', passed: data.finalValidationChecklist.newsRiskAcceptable },
              { label: 'Institutional Spread (< $0.60)', passed: data.finalValidationChecklist.spreadAcceptable },
              { label: 'Duplicate Suppressed', passed: data.finalValidationChecklist.notDuplicate },
              { label: 'Within Exposure Cap (< 3)', passed: data.finalValidationChecklist.withinExposureCap },
              { label: 'Executable Order Type', passed: data.finalValidationChecklist.orderTypeSupported }
            ].map((check, idx) => (
              <div
                key={idx}
                className={cn(
                  "p-3 rounded-xl border flex items-center justify-between text-xs",
                  check.passed
                    ? "bg-emerald-950/15 border-emerald-500/20 text-slate-200"
                    : "bg-rose-950/20 border-rose-500/30 text-rose-300"
                )}
              >
                <span className="font-semibold">{check.label}</span>
                {check.passed ? (
                  <CheckCircle2 size={16} className="text-emerald-400 flex-shrink-0" />
                ) : (
                  <AlertCircle size={16} className="text-rose-400 flex-shrink-0" />
                )}
              </div>
            ))}
          </div>
        )}

        {data?.finalValidationChecklist?.reasons && data.finalValidationChecklist.reasons.length > 0 && (
          <div className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 block">Checklist Reason Details:</span>
            {data.finalValidationChecklist.reasons.map((r, i) => (
              <p key={i} className="text-xs text-amber-300 font-mono">• {r}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
