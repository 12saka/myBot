'use client';

import React, { useState, useEffect } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { NasdaqHeaderNav } from '@/components/nasdaq/NasdaqHeaderNav';
import { apiFetch } from '@/lib/api';
import {
  BarChart3,
  History,
  Clock,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Layers,
  Activity,
  Target
} from 'lucide-react';

interface PersistedSignalRow {
  id: string;
  symbol: string;
  direction: string;
  strategyKey: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  riskRewardRatio: number;
  winProbability: number;
  createdAt: string;
  aiReasoning?: {
    grade?: string;
    orderType?: string;
    status?: string;
    lifecycleState?: string;
    outcome?: string;
    isOrderFilled?: boolean;
    filledAt?: string;
    filledPrice?: number;
    pnlR?: number;
    mfeR?: number;
    maeR?: number;
    publishedAtEt?: string;
    publishedAtEat?: string;
  };
}

export default function NasdaqHistoryPage() {
  const [signals, setSignals] = useState<PersistedSignalRow[]>([]);
  const [audit, setAudit] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState<string | null>(null);

  const loadAudit = async (forceRefresh = false) => {
    setAuditLoading(true);
    try {
      const res = await apiFetch<any>(`/api/v2/nasdaq/accuracy-audit${forceRefresh ? '?forceRefresh=true' : ''}`);
      setAudit(res);
      setAuditError(null);
    } catch (err: any) {
      setAuditError(err?.message || 'Unable to run live 10-area NASDAQ accuracy audit');
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    apiFetch<any>('/api/v2/signals?symbol=US100&limit=30')
      .then((res) => {
        const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
        setSignals(list.filter((s: any) => s.symbol === 'US100'));
      })
      .catch(() => setSignals([]))
      .finally(() => setLoading(false));

    loadAudit(false);
  }, []);

  const summary = audit?.summary;
  const basis = audit?.data_quality?.basis;
  const integrity = audit?.data_quality?.candle_integrity_15m;
  const stressTests = audit?.execution_cost_stress_test || {};
  const bySetup = audit?.breakdown_by_setup || {};
  const byRegime = audit?.breakdown_by_regime || {};
  const walkForward = audit?.walk_forward;
  const calibration = audit?.confidence_calibration;

  return (
    <div className="space-y-6 pb-16 max-w-7xl mx-auto px-1 sm:px-0">
      <PageHeader
        title="NASDAQ (US100) — 10-Area Accuracy Audit & Live Signal Ledger"
        subtitle="Real 60-day NQ=F walk-forward evaluation, broker cost stress-testing, Brier confidence calibration, and bar-verified live US100 signals."
      />
      <NasdaqHeaderNav />

      {/* Live 10-Area Institutional Audit Controls */}
      <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <BarChart3 size={16} className="text-cyan-400" />
              <span>10-Area Institutional Signal Accuracy Audit (Conservative US100 CFD Costs)</span>
            </h3>
            <p className="text-[11px] text-slate-400 font-mono mt-0.5">
              {audit?.bars_evaluated
                ? `${audit.bars_evaluated.toLocaleString()} real 15M NQ=F bars • Zero lookahead • 0.50 pt trade-through fill rule`
                : 'Running real multi-regime walk-forward audit on 60-day NQ=F candles...'}
            </p>
          </div>
          <button
            onClick={() => loadAudit(true)}
            disabled={auditLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-mono font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={12} className={auditLoading ? 'animate-spin' : ''} />
            <span>{auditLoading ? 'Auditing...' : 'Run Fresh Audit'}</span>
          </button>
        </div>

        {auditError && (
          <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/30 flex items-center gap-2 text-xs text-rose-200">
            <AlertCircle size={15} className="text-rose-400 shrink-0" />
            <span>{auditError}</span>
          </div>
        )}

        {summary ? (
          <>
            {/* Top Core Metrics (Areas 3, 4, 9) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 font-mono">
              <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="text-[9px] uppercase text-slate-500">Signals / Filled</div>
                <div className="text-lg font-bold text-white">{summary.total_signals} / {summary.filled_trades}</div>
                <div className="text-[10px] text-cyan-300">{summary.fill_rate_pct}% fill rate</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="text-[9px] uppercase text-slate-500">Trade Win Rate</div>
                <div className="text-lg font-bold text-emerald-400">{summary.win_rate_pct}%</div>
                <div className="text-[10px] text-slate-400">Dir Acc: {summary.directional_accuracy_pct}%</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="text-[9px] uppercase text-slate-500">Net Expectancy</div>
                <div className={`text-lg font-bold ${summary.net_expectancy_r >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {summary.net_expectancy_r >= 0 ? '+' : ''}{summary.net_expectancy_r}R
                </div>
                <div className="text-[10px] text-slate-400">After spread+slip</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="text-[9px] uppercase text-slate-500">Profit Factor</div>
                <div className="text-lg font-bold text-cyan-300">{summary.profit_factor}</div>
                <div className="text-[10px] text-slate-400">Plan {summary.avg_planned_rr}R</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="text-[9px] uppercase text-slate-500">Max Drawdown</div>
                <div className="text-lg font-bold text-rose-300">{summary.max_drawdown_r}R</div>
                <div className="text-[10px] text-slate-400">Peak-to-trough</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="text-[9px] uppercase text-slate-500">Avg MAE / MFE</div>
                <div className="text-sm font-bold text-white">
                  <span className="text-rose-400">{summary.avg_mae_r}R</span> / <span className="text-emerald-400">+{summary.avg_mfe_r}R</span>
                </div>
                <div className="text-[10px] text-slate-400">Excursion profile</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="text-[9px] uppercase text-slate-500">TP / SL Hit Rate</div>
                <div className="text-sm font-bold text-white">
                  <span className="text-emerald-400">{summary.tp_hit_rate_pct}%</span> / <span className="text-rose-400">{summary.sl_hit_rate_pct}%</span>
                </div>
                <div className="text-[10px] text-slate-400">Filled trades</div>
              </div>
              <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="text-[9px] uppercase text-slate-500">Expiry / Pre-Inv</div>
                <div className="text-sm font-bold text-amber-300">
                  {summary.expiry_rate_pct}% / {summary.pre_fill_invalidation_pct}%
                </div>
                <div className="text-[10px] text-slate-400">Unfilled signals</div>
              </div>
            </div>

            {/* Area 1: Instrument Basis (NQ=F vs US100 CFD) & Candle Integrity */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-2 text-xs font-mono">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-cyan-400" />
                    Area 1: Futures (NQ=F) vs. US100 CFD Basis
                  </span>
                  <Badge variant={basis?.status === 'LIVE' ? 'green' : 'neutral'} size="sm">
                    {basis?.status || 'CHECKING'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">{basis?.note}</p>
                {basis?.futures_price && basis?.cfd_spot_price && (
                  <div className="flex flex-wrap gap-4 text-[11px] pt-1 text-slate-400">
                    <span>NQ=F: <strong className="text-white">{basis.futures_price}</strong></span>
                    <span>{basis.cfd_source}: <strong className="text-white">{basis.cfd_spot_price}</strong></span>
                    <span>Basis: <strong className="text-cyan-300">{basis.basis_pts >= 0 ? '+' : ''}{basis.basis_pts} pts</strong></span>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-2 text-xs font-mono">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Activity size={14} className="text-emerald-400" />
                    Area 1: 15M Candle Integrity Audit
                  </span>
                  <Badge variant={integrity?.status === 'CLEAN' ? 'green' : 'sell'} size="sm">
                    {integrity?.status || 'UNKNOWN'}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-400">
                  <div>Bars: <strong className="text-white">{integrity?.total_bars ?? 0}</strong></div>
                  <div>Dupes: <strong className="text-white">{integrity?.duplicates ?? 0}</strong></div>
                  <div>OHLC Err: <strong className="text-white">{integrity?.ohlc_errors ?? 0}</strong></div>
                  <div>Spikes: <strong className="text-amber-300">{integrity?.extreme_volatility_spikes ?? 0}</strong></div>
                </div>
              </div>
            </div>

            {/* Area 6: Execution Cost Stress Test */}
            <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Target size={14} /> Area 6: Execution Cost Sensitivity Stress Test
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="text-slate-500 border-b border-white/5">
                    <tr>
                      <th className="py-2 pr-4">Scenario</th>
                      <th className="py-2 px-3">Filled</th>
                      <th className="py-2 px-3">Win Rate</th>
                      <th className="py-2 px-3">Net Expectancy</th>
                      <th className="py-2 px-3">Profit Factor</th>
                      <th className="py-2 pl-3">Max DD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-slate-300">
                    {Object.entries(stressTests).map(([k, s]: [string, any]) => (
                      <tr key={k}>
                        <td className="py-2 pr-4 font-bold text-white">{s.label}</td>
                        <td className="py-2 px-3">{s.metrics?.filled_trades ?? 0}</td>
                        <td className="py-2 px-3 text-emerald-400">{s.metrics?.win_rate_pct ?? 0}%</td>
                        <td className={`py-2 px-3 font-bold ${(s.metrics?.net_expectancy_r ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {(s.metrics?.net_expectancy_r ?? 0) >= 0 ? '+' : ''}{s.metrics?.net_expectancy_r ?? 0}R
                        </td>
                        <td className="py-2 px-3 text-cyan-300">{s.metrics?.profit_factor ?? 0}</td>
                        <td className="py-2 pl-3 text-rose-300">{s.metrics?.max_drawdown_r ?? 0}R</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Areas 2 & 9: Breakdown by Setup Type & Market Regime */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                  <Layers size={14} /> Area 2: Breakdown by Setup Type
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="text-slate-500 border-b border-white/5">
                      <tr>
                        <th className="py-1.5 pr-3">Setup</th>
                        <th className="py-1.5 px-2">Filled</th>
                        <th className="py-1.5 px-2">Win%</th>
                        <th className="py-1.5 px-2">Exp (R)</th>
                        <th className="py-1.5 pl-2">PF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-slate-300">
                      {Object.entries(bySetup).map(([st, m]: [string, any]) => (
                        <tr key={st}>
                          <td className="py-1.5 pr-3 font-semibold text-white">{st.replace(/_/g, ' ')}</td>
                          <td className="py-1.5 px-2">{m.filled_trades}</td>
                          <td className="py-1.5 px-2">{m.win_rate_pct}%</td>
                          <td className={`py-1.5 px-2 font-bold ${m.net_expectancy_r >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {m.net_expectancy_r >= 0 ? '+' : ''}{m.net_expectancy_r}R
                          </td>
                          <td className="py-1.5 pl-2 text-cyan-300">{m.profit_factor}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <Activity size={14} /> Area 1/9: Breakdown by Market Regime
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="text-slate-500 border-b border-white/5">
                      <tr>
                        <th className="py-1.5 pr-3">Regime</th>
                        <th className="py-1.5 px-2">Filled</th>
                        <th className="py-1.5 px-2">Win%</th>
                        <th className="py-1.5 px-2">Exp (R)</th>
                        <th className="py-1.5 pl-2">PF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-slate-300">
                      {Object.entries(byRegime).map(([rg, m]: [string, any]) => (
                        <tr key={rg}>
                          <td className="py-1.5 pr-3 font-semibold text-white">{rg.replace(/_/g, ' ')}</td>
                          <td className="py-1.5 px-2">{m.filled_trades}</td>
                          <td className="py-1.5 px-2">{m.win_rate_pct}%</td>
                          <td className={`py-1.5 px-2 font-bold ${m.net_expectancy_r >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {m.net_expectancy_r >= 0 ? '+' : ''}{m.net_expectancy_r}R
                          </td>
                          <td className="py-1.5 pl-2 text-cyan-300">{m.profit_factor}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Areas 8 & 10: Walk-Forward OOS & Confidence Calibration (Brier Score) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {walkForward && (
                <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-2.5 font-mono text-[11px]">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Area 8: Chronological Walk-Forward (In-Sample vs. Untouched OOS)
                  </h4>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-xl bg-slate-900/70 border border-white/5">
                      <div className="text-[10px] text-slate-400">In-Sample (First 60%)</div>
                      <div className="text-sm font-bold text-white mt-0.5">
                        {walkForward.in_sample_60pct?.win_rate_pct}% WR • {walkForward.in_sample_60pct?.net_expectancy_r >= 0 ? '+' : ''}{walkForward.in_sample_60pct?.net_expectancy_r}R
                      </div>
                      <div className="text-[10px] text-slate-500">PF {walkForward.in_sample_60pct?.profit_factor} • {walkForward.in_sample_60pct?.filled_trades} trades</div>
                    </div>
                    <div className="p-3 rounded-xl bg-cyan-950/30 border border-cyan-500/20">
                      <div className="text-[10px] text-cyan-300">Out-of-Sample (Last 40%)</div>
                      <div className="text-sm font-bold text-white mt-0.5">
                        {walkForward.out_of_sample_40pct?.win_rate_pct}% WR • {walkForward.out_of_sample_40pct?.net_expectancy_r >= 0 ? '+' : ''}{walkForward.out_of_sample_40pct?.net_expectancy_r}R
                      </div>
                      <div className="text-[10px] text-slate-400">PF {walkForward.out_of_sample_40pct?.profit_factor} • {walkForward.out_of_sample_40pct?.filled_trades} trades</div>
                    </div>
                  </div>
                </div>
              )}

              {calibration && (
                <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-2.5 font-mono text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-purple-300">
                      Area 10: Confidence Calibration & Brier Score
                    </h4>
                    <span className="px-2 py-0.5 rounded bg-purple-500/15 border border-purple-500/30 text-purple-200 text-[10px]">
                      Brier: {calibration.brier_score !== null ? calibration.brier_score : 'N/A'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400">{calibration.interpretation}</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="text-slate-500 border-b border-white/5">
                        <tr>
                          <th className="py-1 pr-2">Bucket</th>
                          <th className="py-1 px-2">Trades</th>
                          <th className="py-1 px-2">Actual WR</th>
                          <th className="py-1 px-2">Exp (R)</th>
                          <th className="py-1 pl-2">Avg MAE</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-slate-300">
                        {(calibration.buckets || []).map((b: any) => (
                          <tr key={b.bucket}>
                            <td className="py-1 pr-2 font-bold text-white">{b.bucket}</td>
                            <td className="py-1 px-2">{b.trades}</td>
                            <td className="py-1 px-2">{b.actual_win_rate_pct !== null ? `${b.actual_win_rate_pct}%` : '—'}</td>
                            <td className="py-1 px-2">{b.avg_expectancy_r !== null ? `${b.avg_expectancy_r >= 0 ? '+' : ''}${b.avg_expectancy_r}R` : '—'}</td>
                            <td className="py-1 pl-2 text-rose-300">{b.avg_mae_r !== null ? `${b.avg_mae_r}R` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Section 7: Independent Post-News Recovery A/B Performance Report */}
            {audit?.post_news_audit?.status === 'OK' && (
              <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-3 font-mono text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                    Post-News Recovery Performance vs. Naive Immediate-Resume Baseline
                  </h4>
                  <span className="text-[10px] text-slate-400">
                    {audit.post_news_audit.events_analyzed} shock events • {audit.post_news_audit.post_news_signals_generated} signals • {audit.post_news_audit.no_trade_event_pct}% no-trade • Avg {audit.post_news_audit.avg_minutes_from_release_to_signal}m post-release
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-cyan-950/25 border border-cyan-500/20">
                    <div className="text-[10px] text-cyan-300 font-bold">Adaptive 4-Stage Post-News Recovery</div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {audit.post_news_audit.adaptive_recovery_metrics?.win_rate_pct}% WR •{' '}
                      {audit.post_news_audit.adaptive_recovery_metrics?.net_expectancy_r >= 0 ? '+' : ''}
                      {audit.post_news_audit.adaptive_recovery_metrics?.net_expectancy_r}R Exp
                    </div>
                    <div className="text-[10px] text-slate-400">
                      MAE {audit.post_news_audit.adaptive_recovery_metrics?.avg_mae_r}R / MFE +{audit.post_news_audit.adaptive_recovery_metrics?.avg_mfe_r}R ({audit.post_news_audit.adaptive_recovery_metrics?.trades} trades)
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-900/70 border border-white/5">
                    <div className="text-[10px] text-slate-400 font-bold">Naive Immediate Resume After Blackout</div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {audit.post_news_audit.naive_immediate_resume_baseline?.win_rate_pct}% WR •{' '}
                      {audit.post_news_audit.naive_immediate_resume_baseline?.net_expectancy_r >= 0 ? '+' : ''}
                      {audit.post_news_audit.naive_immediate_resume_baseline?.net_expectancy_r}R Exp
                    </div>
                    <div className="text-[10px] text-slate-500">
                      MAE {audit.post_news_audit.naive_immediate_resume_baseline?.avg_mae_r}R / MFE +{audit.post_news_audit.naive_immediate_resume_baseline?.avg_mfe_r}R ({audit.post_news_audit.naive_immediate_resume_baseline?.trades} trades)
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-slate-400 font-mono">
            {auditLoading ? 'Executing live 60-day NQ=F walk-forward accuracy audit...' : 'Audit data unavailable.'}
          </p>
        )}
      </div>

      {/* Live Persisted US100 Signal Ledger (Bar-Replay Verified) */}
      <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4">
        <div className="flex items-center justify-between border-b border-white/5 pb-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <History size={16} className="text-indigo-400" />
            <span>Persisted Live US100 Signals (Bar-Replay Verified)</span>
          </h3>
          <span className="text-[11px] font-mono text-slate-400">{signals.length} recorded</span>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 font-mono">Loading live signal ledger...</p>
        ) : signals.length > 0 ? (
          <div className="space-y-2.5">
            {signals.map((sig) => {
              const r = sig.aiReasoning || {};
              const status = r.lifecycleState || r.status || 'WAITING_FOR_ENTRY';
              const isFilled = Boolean(r.isOrderFilled || (r.filledPrice && r.filledPrice > 0));
              const hitDate = isFilled && r.filledAt ? new Date(r.filledAt) : null;
              return (
                <div
                  key={sig.id}
                  className="p-3.5 rounded-2xl bg-black/40 border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={sig.direction === 'BUY' ? 'buy' : 'sell'} size="sm">
                        {sig.direction}
                      </Badge>
                      <span className="font-bold text-white">{sig.strategyKey}</span>
                      {r.grade && <span className="text-cyan-300">{r.grade}</span>}
                      <span className="px-2 py-0.5 rounded text-[10px] bg-white/5 border border-white/10 text-slate-300">
                        {String(status).replace(/_/g, ' ')}
                      </span>
                      {typeof r.pnlR === 'number' && (
                        <span className={`font-bold ${r.pnlR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {r.pnlR >= 0 ? '+' : ''}{r.pnlR.toFixed(2)}R
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="flex items-center gap-1">
                        <Clock size={11} className="text-cyan-400" />
                        <span>Published: {r.publishedAtEt || new Date(sig.createdAt).toLocaleString()}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <CheckCircle2 size={11} className={hitDate ? 'text-emerald-400' : 'text-slate-500'} />
                        {hitDate && !isNaN(hitDate.getTime()) ? (
                          <span className="text-emerald-300">
                            Entry Hit: {hitDate.toLocaleDateString()} {hitDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            {r.filledPrice ? ` @ $${Number(r.filledPrice).toFixed(2)}` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-500">Entry Hit: Pending</span>
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                    <span className="text-white">Entry: ${Number(sig.entryPrice).toFixed(2)}</span>
                    <span className="text-rose-400">SL: ${Number(sig.stopLoss).toFixed(2)}</span>
                    <span className="text-emerald-400">TP1: ${Number(sig.takeProfit1).toFixed(2)}</span>
                    {typeof r.mfeR === 'number' && typeof r.maeR === 'number' ? (
                      <span className="text-slate-400">
                        MFE <strong className="text-emerald-400">+{r.mfeR.toFixed(2)}R</strong> / MAE <strong className="text-rose-400">{r.maeR.toFixed(2)}R</strong>
                      </span>
                    ) : (
                      <span className="text-cyan-300">1:{Number(sig.riskRewardRatio).toFixed(2)} R:R</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-400 font-mono">
            No live US100 signals have been published yet. Signals appear here automatically once all 13 confirmations and execution gates pass, and are tracked via live 5M bar replay.
          </p>
        )}
      </div>
    </div>
  );
}
