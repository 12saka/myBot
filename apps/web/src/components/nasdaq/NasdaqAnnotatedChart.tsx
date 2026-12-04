'use client';

import React, { useState } from 'react';
import { Layers, Target, Compass } from 'lucide-react';
import { TradingViewWidget } from '@/components/charts/TradingViewWidget';
import { cn } from '@/lib/utils';
import type { NasdaqEngineOverviewData } from '@trademind/shared';

interface NasdaqAnnotatedChartProps {
  data: NasdaqEngineOverviewData | null;
  height?: number;
}

const TIMEFRAMES: Array<{ label: string; tvInterval: string }> = [
  { label: '5M', tvInterval: '5' },
  { label: '15M', tvInterval: '15' },
  { label: '1H', tvInterval: '60' },
  { label: '4H', tvInterval: '240' },
];

export function NasdaqAnnotatedChart({ data, height = 500 }: NasdaqAnnotatedChartProps) {
  const [interval, setInterval] = useState<string>('15');
  const [feedSymbol, setFeedSymbol] = useState<'OANDA:NAS100USD' | 'NASDAQ:NDX'>('OANDA:NAS100USD');

  const sig = data?.active_signal;
  const vp = data?.volume_profile;
  const session = data?.session;

  return (
    <div className="rounded-3xl bg-[#0B0F17] border border-cyan-500/20 shadow-2xl overflow-hidden">
      {/* Chart Toolbar */}
      <div className="px-4 py-3 border-b border-white/5 flex flex-wrap items-center justify-between gap-2 bg-slate-950/60">
        <div className="flex flex-wrap items-center gap-2">
          <Compass size={16} className="text-cyan-400" />
          <span className="text-xs sm:text-sm font-bold text-white">Live NASDAQ-100 Institutional Chart</span>
          <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-lg border border-white/10 text-[10px] font-mono">
            {(['OANDA:NAS100USD', 'NASDAQ:NDX'] as const).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setFeedSymbol(sym)}
                className={cn(
                  'px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer',
                  feedSymbol === sym ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
                )}
              >
                {sym === 'OANDA:NAS100USD' ? 'US100 CFD' : 'NDX Cash'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/10">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.label}
              type="button"
              onClick={() => setInterval(tf.tvInterval)}
              className={cn(
                'px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer',
                interval === tf.tvInterval
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-white'
              )}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live TradingView Chart */}
      <div style={{ height }} className="w-full bg-[#060910]">
        <TradingViewWidget
          symbol={feedSymbol}
          containerId={`tv_nasdaq_${feedSymbol.replace(/[^A-Z0-9]/g, '')}`}
          interval={interval}
          height={height}
          theme="dark"
          entryPrice={sig?.entry_price}
          stopLoss={sig?.stop_loss}
          tp1={sig?.take_profit_1}
          tp2={sig?.take_profit_2}
        />
      </div>

      {/* Live Structural Levels Strip (Real ORB, Volume Profile & Key Pools) */}
      <div className="px-4 py-3 border-t border-white/5 bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-300">
          {session?.orb_established && session.orb_low && session.orb_high && (
            <span className="flex items-center gap-1">
              <Target size={12} className="text-cyan-400" />
              <span className="text-slate-400">NY ORB:</span>
              <strong className="text-white">${session.orb_low.toFixed(2)} – ${session.orb_high.toFixed(2)}</strong>
            </span>
          )}
          {vp && vp.poc > 0 && (
            <span className="flex items-center gap-1">
              <Layers size={12} className="text-emerald-400" />
              <span className="text-slate-400">VAL/POC/VAH:</span>
              <strong className="text-emerald-300">${vp.val.toFixed(1)}</strong>
              <span className="text-slate-500">/</span>
              <strong className="text-cyan-300">${vp.poc.toFixed(1)}</strong>
              <span className="text-slate-500">/</span>
              <strong className="text-rose-300">${vp.vah.toFixed(1)}</strong>
            </span>
          )}
        </div>
        <span className="text-[10px] text-slate-500">
          {sig && sig.direction !== 'WAIT'
            ? `Active ${sig.direction} Overlay @ $${sig.entry_price.toFixed(2)}`
            : 'Real-Time Exchange-Backed Levels'}
        </span>
      </div>
    </div>
  );
}
