'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Target,
  Activity,
  Shield,
  History,
  Compass,
  Cpu,
  Flame,
  RefreshCw
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Overview Cockpit', href: '/dashboard/engines/nasdaq', icon: Compass },
  { label: 'Entry Optimization', href: '/dashboard/engines/nasdaq/entries', icon: Target },
  { label: 'Macro, Breadth & News', href: '/dashboard/engines/nasdaq/fundamentals', icon: Activity },
  { label: 'Risk Guardian', href: '/dashboard/engines/nasdaq/risk', icon: Shield },
  { label: 'Signal Ledger', href: '/dashboard/engines/nasdaq/history', icon: History },
];

interface NasdaqHeaderNavProps {
  currentPrice?: number;
  spread?: number;
  session?: string;
  dataQuality?: 'PRIME' | 'DEGRADED' | 'OFFLINE';
  refreshing?: boolean;
  onRefresh?: () => void;
}

export function NasdaqHeaderNav({
  currentPrice,
  spread,
  session,
  dataQuality,
  refreshing,
  onRefresh
}: NasdaqHeaderNavProps) {
  const pathname = usePathname();

  return (
    <div className="w-full space-y-4">
      {/* Luxury NASDAQ-100 Engine Branding Banner (Visual parity with GoldHeaderNav) */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0B0F17] via-[#0F1829] to-[#0B0F17] border border-cyan-500/25 p-4 sm:p-5 shadow-2xl">
        {/* Subtle Electric Cyan / Indigo ambient glows */}
        <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-72 h-72 rounded-full bg-indigo-600/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-cyan-400 via-sky-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 border border-cyan-300/40 shrink-0">
              <Cpu className="text-slate-950" size={24} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  Institutional Intelligence
                </span>
                <span className="text-xs font-mono text-slate-400">v2.0 PROD</span>
                {dataQuality && (
                  <span
                    className={cn(
                      'text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border',
                      dataQuality === 'PRIME'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : dataQuality === 'DEGRADED'
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    )}
                  >
                    FEED: {dataQuality}
                  </span>
                )}
                <Link
                  href="/dashboard/engines/gold"
                  className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition-colors flex items-center gap-1"
                >
                  <Flame size={11} className="text-amber-400" />
                  <span>Switch to MasterGold</span>
                </Link>
              </div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white mt-0.5">
                TradeMind{' '}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-200 via-cyan-400 to-indigo-400">
                  NASDAQ Engine
                </span>
              </h1>
            </div>
          </div>

          {/* Inline Live HUD Pills */}
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1 lg:pb-0">
            {currentPrice !== undefined && currentPrice > 0 && (
              <div className="px-3.5 py-1.5 rounded-xl bg-black/40 border border-cyan-500/20 backdrop-blur-md shrink-0">
                <div className="text-[10px] uppercase font-bold text-slate-400">US100 Live</div>
                <div className="text-base font-black font-mono text-cyan-300">
                  ${Number(currentPrice).toFixed(2)}
                </div>
              </div>
            )}
            {spread !== undefined && (
              <div className="px-3.5 py-1.5 rounded-xl bg-black/40 border border-cyan-500/20 backdrop-blur-md shrink-0">
                <div className="text-[10px] uppercase font-bold text-slate-400">Spread</div>
                <div
                  className={cn(
                    'text-base font-black font-mono',
                    Number(spread) <= 1.0 ? 'text-emerald-400' : Number(spread) <= 2.5 ? 'text-amber-400' : 'text-rose-400'
                  )}
                >
                  {Number(spread).toFixed(2)} pts
                </div>
              </div>
            )}
            {session && (
              <div className="px-3.5 py-1.5 rounded-xl bg-black/40 border border-cyan-500/20 backdrop-blur-md shrink-0">
                <div className="text-[10px] uppercase font-bold text-slate-400">Active Session</div>
                <div className="text-xs font-bold text-slate-200 flex items-center gap-1.5 mt-0.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {session}
                </div>
              </div>
            )}
            {onRefresh && (
              <button
                onClick={onRefresh}
                disabled={refreshing}
                className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-white flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
              >
                <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />
                <span>Sync</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Luxury Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none border-b border-cyan-500/15">
        {NAV_ITEMS.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group relative flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-200 cursor-pointer',
                isActive
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 shadow-lg shadow-cyan-500/10'
                  : 'bg-black/20 text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-white/5'
              )}
            >
              <Icon
                size={15}
                className={cn(
                  'transition-colors',
                  isActive ? 'text-cyan-400' : 'text-slate-500 group-hover:text-cyan-300'
                )}
              />
              <span>{item.label}</span>
              {isActive && <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse ml-0.5" />}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
