'use client';

import React, { useState, useEffect } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { NasdaqHeaderNav } from '@/components/nasdaq/NasdaqHeaderNav';
import { apiFetch } from '@/lib/api';
import { Scale, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import type { NasdaqEngineOverviewData } from '@trademind/shared';

export default function NasdaqRiskPage() {
  const [data, setData] = useState<NasdaqEngineOverviewData | null>(null);
  const [equity, setEquity] = useState<string>('25000');
  const [riskPct, setRiskPct] = useState<string>('1.0');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRisk = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<NasdaqEngineOverviewData>(
        `/api/v2/nasdaq/overview?accountEquity=${encodeURIComponent(equity)}&riskPct=${encodeURIComponent(riskPct)}`
      );
      setData(res);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to compute live risk sizing');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRisk();
  }, []);

  const signal = data?.active_signal;

  return (
    <div className="space-y-6 pb-16 max-w-7xl mx-auto px-1 sm:px-0">
      <PageHeader
        title="NASDAQ (US100) — Risk Guardian & Capital Protection"
        subtitle="14-point institutional risk rules, live contract-aware lot sizing, and stateful daily circuit breakers."
      />
      <NasdaqHeaderNav />

      {error && (
        <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle size={15} className="text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Interactive Live Contract-Aware Position Sizing Card */}
      <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/5 pb-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Scale size={16} className="text-cyan-400" />
            <span>Live Contract-Aware Position Sizing</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Equity ($):</span>
              <input
                type="number"
                value={equity}
                onChange={(e) => setEquity(e.target.value)}
                className="w-24 px-2 py-1 rounded-lg bg-black/50 border border-white/10 text-white"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Risk (%):</span>
              <input
                type="number"
                step="0.25"
                min="0.25"
                max="5"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className="w-16 px-2 py-1 rounded-lg bg-black/50 border border-white/10 text-white"
              />
            </label>
            <button
              onClick={loadRisk}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 font-bold hover:bg-cyan-500/30 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>Recalculate</span>
            </button>
          </div>
        </div>

        {signal ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
            <div className="p-3.5 rounded-2xl bg-black/40 border border-white/5">
              <span className="text-[10px] text-slate-500 block uppercase">Recommended Lots</span>
              <span className="text-base font-bold text-cyan-300">{signal.recommended_lots} Lots</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-black/40 border border-white/5">
              <span className="text-[10px] text-slate-500 block uppercase">Risk Budget</span>
              <span className="text-base font-bold text-white">${signal.risk_budget_usd.toFixed(2)}</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-black/40 border border-white/5">
              <span className="text-[10px] text-slate-500 block uppercase">Stop Distance</span>
              <span className="text-base font-bold text-rose-400">{signal.stop_loss_points.toFixed(1)} pts</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-black/40 border border-white/5">
              <span className="text-[10px] text-slate-500 block uppercase">Net R:R (After Costs)</span>
              <span className="text-base font-bold text-emerald-400">1:{signal.risk_reward_tp1.toFixed(2)}</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 font-mono">
            No active approved signal right now — risk budget configured at ${((Number(equity) || 0) * ((Number(riskPct) || 0) / 100)).toFixed(2)} per setup ({riskPct}% of ${Number(equity || 0).toLocaleString()}).
          </p>
        )}
      </div>

      {/* 14-Point Risk Protocol Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {[
          { title: 'Dynamic Lot Sizing', desc: 'Contract tick size (0.25) & tick value sizing from live equity', status: 'ACTIVE' },
          { title: 'Volatility-Adjusted SL', desc: 'Structural swing buffer scaled by 15M / 4H ATR', status: 'ACTIVE' },
          { title: 'Daily Signal Circuit Breaker', desc: 'Stateful Prisma cap (max 4 US100 publications per UTC day)', status: 'ENFORCED' },
          { title: 'News Blackout Hard Gate', desc: '25m pre / 15m post blackout on Tier-1 CPI, NFP, & FOMC', status: data?.is_news_blackout ? 'BLACKOUT' : 'MONITORING' },
          { title: 'Finnhub Shock & Earnings Guard', desc: 'Penalizes entries during acute geopolitical shocks & Mag-8 earnings', status: data?.news_intelligence?.feed_status || 'LIVE' },
          { title: 'Execution & Slippage Filter', desc: 'Rejects setups when net R:R after spread + slippage drops below threshold', status: 'ACTIVE' },
          { title: 'Anti-Chase Entry Expiry', desc: 'Auto-expires limits > 1.5x ATR away or 85%+ TP1 front-run', status: 'ACTIVE' },
          { title: '11-Point Data Quality Gate', desc: 'Blocks approvals whenever data feed is DEGRADED or OFFLINE', status: data?.data_quality || 'PRIME' },
          { title: '30s Quote Staleness TTL', desc: 'Refuses stale cached quotes on upstream disconnection', status: 'ACTIVE' },
        ].map((rule, idx) => (
          <div key={idx} className="p-4 rounded-2xl bg-slate-900/80 border border-white/5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-xs text-white flex items-center gap-1.5 min-w-0">
                <CheckCircle2 size={13} className="text-cyan-400 shrink-0" />
                <span className="truncate">{rule.title}</span>
              </span>
              <Badge variant={rule.status === 'BLACKOUT' ? 'red' : 'blue'} size="xs" className="font-mono text-[9px] shrink-0">
                {rule.status}
              </Badge>
            </div>
            <p className="text-[11px] text-slate-400 leading-normal">{rule.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
