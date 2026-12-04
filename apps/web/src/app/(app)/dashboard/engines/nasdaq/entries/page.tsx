'use client';

import React, { useState, useEffect } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { NasdaqHeaderNav } from '@/components/nasdaq/NasdaqHeaderNav';
import { apiFetch } from '@/lib/api';
import { CheckCircle2, AlertTriangle, Layers, Clock, ShieldCheck } from 'lucide-react';
import type { NasdaqEngineOverviewData } from '@trademind/shared';

export default function NasdaqEntriesPage() {
  const [data, setData] = useState<NasdaqEngineOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<NasdaqEngineOverviewData>('/api/v2/nasdaq/overview')
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err: any) => setError(err.message || 'Failed to load live entry telemetry'))
      .finally(() => setLoading(false));
  }, []);

  const sig = data?.active_signal;
  const execQ = sig?.execution_quality;

  return (
    <div className="space-y-6 pb-16 max-w-7xl mx-auto px-1 sm:px-0">
      <PageHeader
        title="NASDAQ (US100) — Entry Point Optimization"
        subtitle="Strategy-specific 13-step confirmation, execution-aware Bid/Ask & anti-chase validation, and ranked SMC POIs."
      />
      <NasdaqHeaderNav />

      {error && (
        <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle size={15} className="text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Active Signal Publication & Execution Quality Strip */}
      {sig && sig.direction !== 'WAIT' && (
        <div className="p-4 sm:p-5 rounded-2xl bg-cyan-950/30 border border-cyan-500/30 space-y-3 text-xs font-mono">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={sig.direction === 'BUY' ? 'buy' : 'sell'} size="sm">
                {sig.direction} {sig.order_type}
              </Badge>
              <span className="text-white font-bold">Entry ${sig.entry_price.toFixed(2)}</span>
              <span className="text-rose-300">SL ${sig.stop_loss.toFixed(2)}</span>
              <span className="text-emerald-400">TP1 ${sig.take_profit_1.toFixed(2)}</span>
              {sig.take_profit_3 && <span className="text-teal-300">TP3 ${sig.take_profit_3.toFixed(2)}</span>}
            </div>
            <div className="flex items-center gap-1.5 text-cyan-300">
              <Clock size={14} className="shrink-0" />
              <span>
                Published: {sig.published_at_et || sig.created_at_utc}
                {sig.published_at_eat ? ` (${sig.published_at_eat})` : ''}
              </span>
            </div>
          </div>
          {execQ && (
            <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-300">
              <span className="flex items-center gap-1 text-emerald-300 font-bold">
                <ShieldCheck size={13} />
                Execution: {execQ.status} ({execQ.execution_score}/100)
              </span>
              <span>Spread: {execQ.live_spread_pts} pts</span>
              <span>Est. Slippage: {execQ.expected_slippage_pts} pts</span>
              <span>Net R:R After Costs: 1:{execQ.net_rr_tp1.toFixed(2)}</span>
              <span>Entry Dist: {execQ.entry_distance_atr}x ATR</span>
            </div>
          )}
        </div>
      )}

      {/* 13-Step Checklist Full View */}
      <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <CheckCircle2 size={18} className="text-cyan-400" />
            <span>13-Step Confirmation Sequence Status</span>
          </h2>
          <Badge variant="blue" size="sm" className="font-mono text-[11px]">
            STRATEGY-SPECIFIC VERIFICATION
          </Badge>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {loading && !data ? (
            <p className="text-xs text-slate-500">Loading checklist...</p>
          ) : data?.confirmation_checklist && data.confirmation_checklist.length > 0 ? (
            data.confirmation_checklist.map((step, idx) => (
              <div key={idx} className="p-3.5 rounded-2xl bg-black/40 border border-white/5 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-cyan-500/10 text-cyan-400 font-mono text-[10px] flex items-center justify-center font-bold shrink-0">
                      {step.step_number}
                    </span>
                    <span className="font-semibold text-xs text-white">{step.name}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono pl-7 break-words">{step.detail}</p>
                </div>
                <Badge variant={step.status === 'PASS' ? 'green' : 'red'} size="sm" className="font-mono text-[10px] shrink-0">
                  {step.status}
                </Badge>
              </div>
            ))
          ) : (
            <p className="text-xs text-slate-500">No active candidate setup currently undergoing 13-step confirmation.</p>
          )}
        </div>
      </div>

      {/* Candidate POIs, Order Blocks & Expiration Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Layers size={16} className="text-indigo-400" />
            <span>Ranked Fair Value Gaps &amp; Order Blocks</span>
          </h3>
          <div className="space-y-2.5">
            {data?.active_fvgs && data.active_fvgs.length > 0 ? (
              data.active_fvgs.map((fvg, idx) => (
                <div key={idx} className="p-3.5 rounded-2xl bg-black/40 border border-white/5 flex items-center justify-between gap-2 text-xs font-mono">
                  <div className="min-w-0">
                    <span className="text-cyan-300 font-bold">{fvg.timeframe} {fvg.direction} FVG</span>
                    <span className="text-[11px] text-slate-400 block truncate">Zone: ${fvg.bottom} – ${fvg.top} (CE: ${fvg.midpoint})</span>
                    <span className="text-[10px] text-slate-500 block">Displacement: {fvg.displacement_score}x ATR</span>
                  </div>
                  <div className="text-right shrink-0">
                    <Badge variant="blue" size="sm" className="font-mono text-xs">
                      {fvg.composite_quality_score}/100
                    </Badge>
                    <span className="text-[10px] text-slate-400 block mt-1">
                      {fvg.mitigated ? 'Mitigated' : 'Fresh'}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-500">No active FVGs in range.</p>
            )}

            {data?.active_order_blocks && data.active_order_blocks.length > 0 && (
              <div className="pt-2 border-t border-white/5 space-y-2">
                <span className="text-[10px] font-mono uppercase text-slate-500 font-bold">Order Blocks / Breaker Blocks</span>
                {data.active_order_blocks.map((ob, idx) => (
                  <div key={idx} className="p-3 rounded-2xl bg-black/40 border border-white/5 flex items-center justify-between gap-2 text-xs font-mono">
                    <div>
                      <span className="text-indigo-300 font-bold">{ob.ob_type} ({ob.polarity})</span>
                      <span className="text-[10px] text-slate-400 block">${ob.low} – ${ob.high}</span>
                    </div>
                    <Badge variant="blue" size="sm" className="text-[10px]">{ob.grade}</Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Clock size={16} className="text-emerald-400" />
            <span>Execution-Aware Anti-Chase &amp; Expiration Rules</span>
          </h3>
          <div className="space-y-3 text-xs text-slate-300 leading-relaxed font-sans">
            <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1">
              <span className="font-bold text-white block">1. Anti-Chase Distance Guard (&gt; 1.5x ATR)</span>
              <p className="text-[11px] text-slate-400">Limit setups whose live distance exceeds 1.5× 15M ATR or front-run 85%+ toward TP1 are automatically expired so entries are never chased.</p>
            </div>
            <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1">
              <span className="font-bold text-white block">2. Net R:R After Spread &amp; Slippage</span>
              <p className="text-[11px] text-slate-400">Every candidate is priced on executable Bid/Ask with volatility-adjusted slippage and rejected if net R:R after costs falls below strategy minimums.</p>
            </div>
            <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1">
              <span className="font-bold text-white block">3. News Blackout &amp; Structural Invalidation</span>
              <p className="text-[11px] text-slate-400">Pending orders are auto-cancelled on closed-candle structural breaks or 25 minutes before Tier-1 USD releases (CPI, NFP, FOMC).</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
