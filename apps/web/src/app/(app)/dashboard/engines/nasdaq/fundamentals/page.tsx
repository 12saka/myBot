'use client';

import React, { useState, useEffect } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { NasdaqHeaderNav } from '@/components/nasdaq/NasdaqHeaderNav';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Activity, Cpu, Newspaper, Calendar, AlertTriangle, ExternalLink } from 'lucide-react';
import type { NasdaqEngineOverviewData } from '@trademind/shared';

function fmtSigned(val?: number | null, decimals = 2, suffix = ''): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(decimals)}${suffix}`;
}

export default function NasdaqFundamentalsPage() {
  const [data, setData] = useState<NasdaqEngineOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<NasdaqEngineOverviewData>('/api/v2/nasdaq/overview')
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err: any) => setError(err.message || 'Failed to load live macro & breadth data'))
      .finally(() => setLoading(false));
  }, []);

  const macro = data?.macro;
  const yields = data?.yields;
  const breadth = data?.market_breadth;
  const newsIntel = data?.news_intelligence;
  const calendar = data?.calendar_events || [];

  return (
    <div className="space-y-6 pb-16 max-w-7xl mx-auto px-1 sm:px-0">
      <PageHeader
        title="NASDAQ (US100) — Macro, 34-Symbol Breadth & Finnhub News"
        subtitle="Live US Treasury yield curve, 34-constituent NASDAQ-100 participation, Finnhub breaking headlines, and USD economic calendar."
      />
      <NasdaqHeaderNav />

      {error && (
        <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle size={15} className="text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="p-8 text-center text-xs text-slate-400 font-mono">Loading live macro, breadth &amp; Finnhub intelligence...</div>
      ) : (
        <>
          {/* 1. Yield Curve & Volatility Matrix */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-3xl bg-slate-900/80 border border-white/5 space-y-2">
              <span className="text-[10px] font-mono text-slate-500 uppercase font-bold">US Treasury Yields (2Y / 10Y / 30Y)</span>
              <div className="text-2xl sm:text-3xl font-black font-mono text-white">
                {yields ? `${yields.us10y.toFixed(3)}%` : '—'}
                <span className="text-xs text-slate-400 font-normal ml-2">10Y</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="text-slate-400">
                  2Y: {yields ? `${yields.us02y.toFixed(3)}%` : '—'} • 30Y: {yields ? `${yields.us30y.toFixed(3)}%` : '—'}
                </span>
                <Badge
                  variant={yields?.tech_duration_pressure?.includes('HEADWIND') ? 'red' : 'green'}
                  size="sm"
                >
                  {yields?.tech_duration_pressure || '—'}
                </Badge>
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-slate-900/80 border border-white/5 space-y-2">
              <span className="text-[10px] font-mono text-slate-500 uppercase font-bold">Yield Curve 2s10s Slope &amp; Real Yield</span>
              <div className="text-2xl sm:text-3xl font-black font-mono text-cyan-300">
                {yields ? fmtSigned(yields.curve_2s10s_bps, 1, ' bps') : '—'}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-400">
                <span>2s30s: {yields ? fmtSigned(yields.curve_2s30s_bps, 1, ' bps') : '—'}</span>
                <span>Real Proxy: {yields ? `${yields.real_yield_proxy.toFixed(2)}%` : '—'}</span>
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-slate-900/80 border border-white/5 space-y-2">
              <span className="text-[10px] font-mono text-slate-500 uppercase font-bold">VIX / VXN &amp; 20D Correlations</span>
              <div className="text-2xl sm:text-3xl font-black font-mono text-white">
                {macro ? macro.vix.toFixed(2) : '—'}
                <span className="text-sm text-cyan-300 font-bold ml-2">
                  VXN {breadth?.vxn ? breadth.vxn.toFixed(2) : '—'}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-400">
                <span>Corr10Y: {macro ? fmtSigned(macro.rolling_correlation_us10y_us100_20, 2) : '—'}</span>
                <span>CorrVIX: {macro ? fmtSigned(macro.rolling_correlation_vix_us100_20, 2) : '—'}</span>
              </div>
            </div>
          </div>

          {/* 2. Live 34-Symbol NASDAQ-100 Market Breadth Dashboard */}
          {breadth && (
            <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/5 pb-3">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Cpu size={16} className="text-cyan-400 shrink-0" />
                  <span>Live NASDAQ-100 Market Breadth ({breadth.constituents_analyzed} Top Constituents)</span>
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={breadth.breadth_assessment.includes('BULLISH') ? 'green' : breadth.breadth_assessment.includes('BEARISH') ? 'red' : 'blue'}
                    size="sm"
                    className="font-mono text-xs"
                  >
                    {breadth.breadth_assessment} ({breadth.breadth_score}/100)
                  </Badge>
                  {breadth.mega_cap_divergence && (
                    <Badge variant="red" size="sm" className="font-mono text-[10px]">
                      MEGA-CAP DIVERGENCE
                    </Badge>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
                <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1">
                  <span className="text-[10px] text-slate-500 block uppercase">Adv / Dec</span>
                  <div className="text-base font-bold text-white">
                    <span className="text-emerald-400">{breadth.advancing_count}</span> / <span className="text-rose-400">{breadth.declining_count}</span>
                  </div>
                  <span className="text-[10px] text-slate-400">A/D Ratio: {breadth.advance_decline_ratio}</span>
                </div>

                <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1">
                  <span className="text-[10px] text-slate-500 block uppercase">Up Volume %</span>
                  <div className={cn('text-base font-bold', breadth.up_volume_pct >= 55 ? 'text-emerald-400' : breadth.up_volume_pct <= 45 ? 'text-rose-400' : 'text-white')}>
                    {breadth.up_volume_pct}%
                  </div>
                  <span className="text-[10px] text-slate-400">{breadth.volume_participation}</span>
                </div>

                <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1">
                  <span className="text-[10px] text-slate-500 block uppercase">QQQE vs QQQ</span>
                  <div className="text-base font-bold text-cyan-300">{fmtSigned(breadth.equal_vs_cap_spread_pct, 2, '%')}</div>
                  <span className="text-[10px] text-slate-400">QQQ {fmtSigned(breadth.qqq_change_pct, 2, '%')}</span>
                </div>

                <div className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1">
                  <span className="text-[10px] text-slate-500 block uppercase">SOXX &amp; Mag-8</span>
                  <div className={cn('text-base font-bold', breadth.soxx_change_pct >= 0 ? 'text-emerald-400' : 'text-rose-400')}>
                    {fmtSigned(breadth.soxx_change_pct, 2, '%')}
                  </div>
                  <span className="text-[10px] text-slate-400">Mag-8: {breadth.mega_cap_participation}</span>
                </div>
              </div>

              {/* Technical Breadth Bars (% Above VWAP / EMA20 / SMA50 / SMA200) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {[
                  { label: '% Above VWAP', val: breadth.pct_above_vwap },
                  { label: '% Above 20 EMA', val: breadth.pct_above_ema20 },
                  { label: '% Above 50 SMA', val: breadth.pct_above_sma50 },
                  { label: '% Above 200 SMA', val: breadth.pct_above_sma200 },
                ].map((m) => (
                  <div key={m.label} className="p-3 rounded-xl bg-black/30 border border-white/5 space-y-1.5 font-mono">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">{m.label}</span>
                      <span className="text-white font-bold">{m.val}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={cn('h-full rounded-full', m.val >= 55 ? 'bg-emerald-400' : m.val <= 45 ? 'bg-rose-400' : 'bg-cyan-400')}
                        style={{ width: `${Math.min(100, Math.max(0, m.val))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. Live Finnhub News Intelligence & USD Economic Calendar */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Finnhub Breaking Headlines & Mag-8 Earnings */}
            <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Newspaper size={16} className="text-cyan-400" />
                  <span>Finnhub Live News &amp; Mag-8 Earnings</span>
                </h3>
                {newsIntel && (
                  <Badge
                    variant={newsIntel.sentiment_bias === 'BULLISH_CATALYST' ? 'green' : newsIntel.sentiment_bias === 'BEARISH_SHOCK' ? 'red' : 'blue'}
                    size="sm"
                    className="font-mono text-[10px]"
                  >
                    {newsIntel.sentiment_bias} ({fmtSigned(newsIntel.net_sentiment_score, 1)})
                  </Badge>
                )}
              </div>

              {newsIntel?.upcoming_mag8_earnings && newsIntel.upcoming_mag8_earnings.length > 0 && (
                <div className="p-3 rounded-2xl bg-amber-950/20 border border-amber-500/25 space-y-1.5 text-xs font-mono">
                  <span className="text-[10px] text-amber-300 font-bold uppercase block">Watched Tech/Semi Earnings (Next 7d)</span>
                  <div className="flex flex-wrap gap-2">
                    {newsIntel.upcoming_mag8_earnings.map((e, i) => (
                      <span key={i} className="px-2 py-1 rounded-lg bg-black/40 border border-white/10 text-amber-200 text-[11px]">
                        {e.symbol} • {e.date} {e.hour?.toUpperCase()}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                {newsIntel?.top_headlines && newsIntel.top_headlines.length > 0 ? (
                  newsIntel.top_headlines.slice(0, 6).map((h, i) => (
                    <div key={i} className="p-3 rounded-2xl bg-black/40 border border-white/5 space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-white leading-snug">{h.headline}</span>
                        <Badge
                          variant={h.sentiment === 'BULLISH' ? 'green' : h.sentiment === 'BEARISH' ? 'red' : 'blue'}
                          size="sm"
                          className="font-mono text-[9px] shrink-0"
                        >
                          {h.sentiment}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                        <span>{h.source} • {h.category} • Impact {fmtSigned(h.impact_score, 0)}</span>
                        {h.url && (
                          <a href={h.url} target="_blank" rel="noreferrer" className="text-cyan-400 hover:underline flex items-center gap-1">
                            <span>Source</span>
                            <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500">{newsIntel?.summary || 'No NASDAQ-relevant breaking headlines in window.'}</p>
                )}
              </div>
            </div>

            {/* ForexFactory USD Economic Calendar */}
            <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Calendar size={16} className="text-indigo-400" />
                  <span>USD High/Medium Economic Calendar</span>
                </h3>
                <Badge variant={data?.is_news_blackout ? 'red' : 'green'} size="sm" className="font-mono text-[10px]">
                  {data?.is_news_blackout ? 'BLACKOUT ACTIVE' : `CALENDAR: ${data?.calendar_feed_status || 'LIVE'}`}
                </Badge>
              </div>
              <div className="space-y-2.5">
                {calendar.length > 0 ? (
                  calendar.map((ev, i) => (
                    <div key={i} className="p-3 rounded-2xl bg-black/40 border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{ev.title}</div>
                        <div className="text-[10px] text-slate-400">
                          Fcst: {ev.forecast || '—'} • Prev: {ev.previous || '—'} • Act: {ev.actual || 'Pending'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {ev.surprise_direction && ev.surprise_direction !== 'PENDING' && (
                          <Badge variant={ev.surprise_direction === 'COLD_DOVISH' ? 'green' : 'red'} size="sm" className="text-[9px]">
                            {ev.surprise_direction}
                          </Badge>
                        )}
                        <Badge variant={ev.impact === 'HIGH' ? 'red' : 'blue'} size="sm" className="text-[10px]">
                          {ev.impact}
                        </Badge>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500">No upcoming high/medium-impact USD releases this week.</p>
                )}
              </div>
            </div>
          </div>

          {/* 4-Stage Post-News Recovery & Adaptive Market Reassessment */}
          {data?.post_news_recovery && (
            <div className="p-5 sm:p-6 rounded-3xl bg-slate-900/80 border border-white/5 space-y-4 font-mono">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white font-sans">4-Stage Post-News Recovery & Adaptive Reassessment</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">{data.post_news_recovery.summary}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={
                      data.post_news_recovery.stage === 'NORMAL' || data.post_news_recovery.stage === 'STAGE_4_CONFIRMED_SIGNAL'
                        ? 'green'
                        : data.post_news_recovery.stage === 'STAGE_1_NEWS_BLACKOUT'
                          ? 'red'
                          : 'blue'
                    }
                    size="sm"
                    className="text-[10px]"
                  >
                    {data.post_news_recovery.stage.replace(/_/g, ' ')}
                  </Badge>
                  {data.post_news_recovery.setup_type !== 'NONE' && (
                    <Badge variant="blue" size="sm" className="text-[10px]">
                      {data.post_news_recovery.setup_type.replace(/_/g, ' ')}
                    </Badge>
                  )}
                </div>
              </div>

              {data.post_news_recovery.news_range_pts !== null && data.post_news_recovery.news_range_pts !== undefined && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                    <div className="text-[9px] uppercase text-slate-500">Pre-News Price</div>
                    <div className="font-bold text-white">{data.post_news_recovery.pre_news_price ?? '—'}</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                    <div className="text-[9px] uppercase text-slate-500">News Reaction Range</div>
                    <div className="font-bold text-cyan-300">
                      {data.post_news_recovery.news_low} – {data.post_news_recovery.news_high}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                    <div className="text-[9px] uppercase text-slate-500">Range Width</div>
                    <div className="font-bold text-amber-300">{data.post_news_recovery.news_range_pts} pts</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-black/40 border border-white/5">
                    <div className="text-[9px] uppercase text-slate-500">Anti-Chase Dist</div>
                    <div className="font-bold text-white">{data.post_news_recovery.anti_chase_distance_atr}x ATR</div>
                  </div>
                </div>
              )}

              {data.post_news_recovery.stability_checks && data.post_news_recovery.stability_checks.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
                  {data.post_news_recovery.stability_checks.map((chk, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-xl border ${chk.passed ? 'bg-emerald-950/20 border-emerald-500/20' : 'bg-amber-950/20 border-amber-500/20'}`}
                    >
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span className="text-white">{chk.name}</span>
                        <span className={chk.passed ? 'text-emerald-400' : 'text-amber-300'}>{chk.passed ? 'PASS' : 'WAIT'}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{chk.detail}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
