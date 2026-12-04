"""
Dedicated 4-Stage Post-News Recovery & Adaptive Market Reassessment Module
for the NASDAQ (US100 / NQ=F) Quantitative Engine.

Stages:
  - NORMAL: No high-impact event in active blackout or recovery window.
  - STAGE_1_NEWS_BLACKOUT: Dangerous event window active — hard block on new entries.
  - STAGE_2_POST_NEWS_RECOVERY: Blackout ended — checks 7 adaptive stability conditions
    (elapsed time, spread normalized, volatility stabilized, data valid, structure updated,
    direction confirmed, anti-chase risk acceptable). Remains in recovery until stabilized.
  - STAGE_3_MARKET_REASSESSMENT: Captures Pre-News Reference Price, News High/Low/Range,
    and classifies the reaction into one of 3 setups:
      1. POST_NEWS_BREAKOUT_CONTINUATION
      2. POST_NEWS_REVERSAL
      3. POST_NEWS_CONSOLIDATION_BREAKOUT
  - STAGE_4_CONFIRMED_SIGNAL: Stability + reassessment + anti-chase cleared; post-news
    execution permitted in confirmed direction.
"""

from typing import List, Dict, Any, Optional, Tuple
from datetime import datetime, timezone
from ..schemas import (
    Candle,
    LiveQuote,
    NewsEvent,
    PostNewsRecoveryState,
    PostNewsStabilityCheck,
)
from ..technical.indicators import TechnicalIndicatorsEngine


class PostNewsRecoveryEngine:
    """
    Adaptive post-news state machine and setup classifier for NASDAQ (US100).
    Never trades on a fixed timer alone — requires volatility, spread, structure,
    and anti-chase verification.
    """

    RECOVERY_HORIZON_MINUTES = 120       # Track post-news recovery up to 2 hours post-release
    MIN_POST_BLACKOUT_MINUTES = 15       # Minimum waiting period after release (30m for FOMC/CPI/NFP)
    MAJOR_EVENT_KEYWORDS = ("FOMC", "FED", "CPI", "NFP", "NON-FARM", "PAYROLL", "PCE", "POWELL", "INTEREST RATE")

    @classmethod
    def _is_major_event(cls, title: str) -> bool:
        up = (title or "").upper()
        return any(k in up for k in cls.MAJOR_EVENT_KEYWORDS)

    @classmethod
    def _parse_event_utc(cls, ev: NewsEvent) -> Optional[datetime]:
        raw = getattr(ev, "time_utc", None) or getattr(ev, "timestamp_utc", None) or ""
        if not raw:
            return None
        try:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except Exception:
            return None

    @classmethod
    def evaluate(
        cls,
        calendar_events: List[NewsEvent],
        is_news_blackout: bool,
        candles_15m: List[Candle],
        candles_5m: List[Candle],
        live_quote: LiveQuote,
        atr_15m: float,
        now_utc: Optional[datetime] = None,
    ) -> PostNewsRecoveryState:
        now = now_utc or datetime.now(timezone.utc)

        # Find the most relevant active or recently released HIGH/EXTREME USD event
        relevant_ev: Optional[NewsEvent] = None
        minutes_since_release: Optional[float] = None

        for ev in calendar_events or []:
            impact = str(getattr(ev, "impact", "")).upper()
            if impact not in ("HIGH", "EXTREME", "RED"):
                continue
            ev_dt = cls._parse_event_utc(ev)
            if not ev_dt:
                continue
            diff_min = (now - ev_dt).total_seconds() / 60.0
            # Event is upcoming within 30m (blackout) OR released within last RECOVERY_HORIZON_MINUTES
            if -30.0 <= diff_min <= cls.RECOVERY_HORIZON_MINUTES:
                if relevant_ev is None or abs(diff_min) < abs(minutes_since_release or 9999.0):
                    relevant_ev = ev
                    minutes_since_release = round(diff_min, 1)

        # Stage 1: Active News Blackout
        if is_news_blackout:
            title = relevant_ev.title if relevant_ev else "High-Impact US Macro Event"
            return PostNewsRecoveryState(
                stage="STAGE_1_NEWS_BLACKOUT",
                event_title=title,
                minutes_since_release=minutes_since_release,
                trading_permitted=False,
                setup_type="NONE",
                allowed_directions=[],
                summary=f"Stage 1 News Blackout active for {title}. New entries blocked until post-release stabilization.",
                stability_checks=[
                    PostNewsStabilityCheck(name="Minimum Time Elapsed", passed=False, detail="Event blackout still active")
                ],
            )

        # Normal Mode: No recent high-impact event within the 120-minute recovery horizon
        if relevant_ev is None or minutes_since_release is None or minutes_since_release < 0:
            return PostNewsRecoveryState(
                stage="NORMAL",
                event_title=None,
                minutes_since_release=None,
                trading_permitted=True,
                setup_type="NONE",
                allowed_directions=["BUY", "SELL"],
                summary="No recent high-impact US macro release in the last 120m. Standard institutional rules active.",
                stability_checks=[],
            )

        # We are post-release (0 <= minutes_since_release <= 120) -> Adaptive Recovery & Reassessment
        ev_title = relevant_ev.title
        ev_dt = cls._parse_event_utc(relevant_ev)
        ev_ts_sec = ev_dt.timestamp() if ev_dt else (now.timestamp() - minutes_since_release * 60.0)
        is_major = cls._is_major_event(ev_title)
        min_wait = 30.0 if is_major else float(cls.MIN_POST_BLACKOUT_MINUTES)

        # Step A: Establish Pre-News Reference Price & News Reaction Range from completed 5M bars
        ev_bar_start_sec = (int(ev_ts_sec) // 300) * 300
        pre_news_bars: List[Candle] = []
        news_bars: List[Candle] = []
        for c in candles_5m or []:
            c_sec = c.timestamp / 1000.0 if c.timestamp > 1e11 else float(c.timestamp)
            if c_sec < ev_bar_start_sec:
                pre_news_bars.append(c)
            else:
                news_bars.append(c)

        pre_news_price = round(pre_news_bars[-1].close, 2) if pre_news_bars else round(live_quote.mid, 2)
        # Initial reaction range = first 3 completed 5M bars (15 minutes) post-release (or available bars)
        initial_reaction_bars = news_bars[:3] if len(news_bars) >= 1 else (candles_5m[-3:] if candles_5m else [])
        news_high = round(max((b.high for b in initial_reaction_bars), default=live_quote.mid), 2)
        news_low = round(min((b.low for b in initial_reaction_bars), default=live_quote.mid), 2)
        news_range = round(max(0.0, news_high - news_low), 2)

        # Compute recent 5M candle range vs pre-news median 5M range to test volatility stabilization
        pre_ranges = sorted([max(0.25, b.high - b.low) for b in pre_news_bars[-20:]])
        median_pre_5m_range = pre_ranges[len(pre_ranges) // 2] if pre_ranges else max(5.0, atr_15m * 0.4)
        latest_5m_range = (news_bars[-1].high - news_bars[-1].low) if news_bars else 0.0
        vol_ratio = round(latest_5m_range / max(1.0, median_pre_5m_range), 2)

        # Evaluate the 7 Adaptive Recovery Conditions
        checks: List[PostNewsStabilityCheck] = []

        c1_time = minutes_since_release >= min_wait
        checks.append(PostNewsStabilityCheck(
            name="Minimum Time Elapsed",
            passed=c1_time,
            detail=f"{minutes_since_release:.0f}m elapsed (min {min_wait:.0f}m for {'major' if is_major else 'standard'} event)"
        ))

        max_spread = 2.50
        c2_spread = (not live_quote.is_stale) and (live_quote.spread <= max_spread)
        checks.append(PostNewsStabilityCheck(
            name="Spread Normalized",
            passed=c2_spread,
            detail=f"Spread {live_quote.spread:.2f} pts (max {max_spread:.2f} pts)"
        ))

        c3_vol = len(news_bars) >= 2 and (vol_ratio <= 2.25)
        checks.append(PostNewsStabilityCheck(
            name="Volatility Stabilized",
            passed=c3_vol,
            detail=f"Latest 5M range {latest_5m_range:.1f} pts = {vol_ratio:.2f}x pre-news median (max 2.25x)"
        ))

        c4_data = len(candles_15m) >= 30 and len(news_bars) >= 2
        checks.append(PostNewsStabilityCheck(
            name="Data Integrity Valid",
            passed=c4_data,
            detail=f"{len(news_bars)} post-news 5M bars & {len(candles_15m)} 15M bars verified"
        ))

        c5_struct = news_range > 0 and len(news_bars) >= 3
        checks.append(PostNewsStabilityCheck(
            name="Market Structure Updated",
            passed=c5_struct,
            detail=f"News range [{news_low:.2f} - {news_high:.2f}] ({news_range:.1f} pts), pre-news {pre_news_price:.2f}"
        ))

        # Step B: Classify Post-News Market Reaction into the 3 Setup Types
        cur_price = live_quote.mid
        last_closed = news_bars[-1] if news_bars else None
        setup_type = "NONE"
        allowed_dirs: List[str] = []
        reaction_detail = "Awaiting confirmed post-news structure"

        if c5_struct and last_closed is not None:
            # Check for consolidation compression in the latest 3 bars after initial spike
            tail_bars = news_bars[3:] if len(news_bars) >= 6 else []
            tail_range = (max(b.high for b in tail_bars[-3:]) - min(b.low for b in tail_bars[-3:])) if len(tail_bars) >= 3 else news_range

            # 1. Breakout Continuation: closed candle broke & held above news_high (or below news_low)
            if last_closed.close > news_high:
                setup_type = "POST_NEWS_BREAKOUT_CONTINUATION"
                allowed_dirs = ["BUY"]
                reaction_detail = f"Closed acceptance above news high ({news_high:.2f}); awaiting pullback retest"
            elif last_closed.close < news_low:
                setup_type = "POST_NEWS_BREAKOUT_CONTINUATION"
                allowed_dirs = ["SELL"]
                reaction_detail = f"Closed acceptance below news low ({news_low:.2f}); awaiting pullback retest"
            else:
                # 2. News Reversal: swept news_high or news_low and closed back inside range
                swept_high = any(b.high > news_high for b in news_bars[3:])
                swept_low = any(b.low < news_low for b in news_bars[3:])
                if swept_high and last_closed.close < news_high and last_closed.close < last_closed.open:
                    setup_type = "POST_NEWS_REVERSAL"
                    allowed_dirs = ["SELL"]
                    reaction_detail = f"Failed breakout / sweep above news high ({news_high:.2f}) rejected back inside range"
                elif swept_low and last_closed.close > news_low and last_closed.close > last_closed.open:
                    setup_type = "POST_NEWS_REVERSAL"
                    allowed_dirs = ["BUY"]
                    reaction_detail = f"Failed breakdown / sweep below news low ({news_low:.2f}) reclaimed inside range"
                # 3. Consolidation Breakout: range compressed < 55% of initial spike
                elif len(tail_bars) >= 3 and tail_range <= 0.55 * news_range:
                    setup_type = "POST_NEWS_CONSOLIDATION_BREAKOUT"
                    allowed_dirs = ["BUY", "SELL"]
                    reaction_detail = f"Post-news range compressed to {tail_range:.1f} pts ({round((tail_range / max(1.0, news_range)) * 100)}% of spike); awaiting break & retest"

        c6_dir = setup_type != "NONE" and len(allowed_dirs) > 0
        checks.append(PostNewsStabilityCheck(
            name="Direction & Setup Confirmed",
            passed=c6_dir,
            detail=reaction_detail
        ))

        # Section 6: Anti-Chase Distance Check (max 1.25x ATR beyond breakout level)
        safe_atr = max(atr_15m, 15.0)
        dist_from_breakout = 0.0
        if setup_type == "POST_NEWS_BREAKOUT_CONTINUATION":
            if "BUY" in allowed_dirs:
                dist_from_breakout = max(0.0, cur_price - news_high)
            elif "SELL" in allowed_dirs:
                dist_from_breakout = max(0.0, news_low - cur_price)
        chase_ratio = round(dist_from_breakout / safe_atr, 2)
        c7_antichase = chase_ratio <= 1.25
        checks.append(PostNewsStabilityCheck(
            name="Anti-Chase Risk Acceptable",
            passed=c7_antichase,
            detail=f"Distance from news breakout {dist_from_breakout:.1f} pts ({chase_ratio:.2f}x ATR, max 1.25x)"
        ))

        core_stability_ok = c1_time and c2_spread and c3_vol and c4_data and c5_struct

        if not core_stability_ok:
            stage = "STAGE_2_POST_NEWS_RECOVERY"
            trading_ok = False
            summary = f"Stage 2 Post-News Recovery ({ev_title}): Waiting for volatility/spread/time stabilization before reassessing entries."
        elif not (c6_dir and c7_antichase):
            stage = "STAGE_3_MARKET_REASSESSMENT"
            trading_ok = False
            summary = (
                f"Stage 3 Market Reassessment ({ev_title}): Market stabilized, "
                + ("but price already ran too far from breakout (anti-chase active)." if not c7_antichase else "awaiting confirmed breakout/reversal/consolidation setup.")
            )
        else:
            stage = "STAGE_4_CONFIRMED_SIGNAL"
            trading_ok = True
            summary = f"Stage 4 Post-News Confirmed ({ev_title}): {setup_type.replace('_', ' ')} cleared all 7 recovery checks ({', '.join(allowed_dirs)} permitted)."

        return PostNewsRecoveryState(
            stage=stage,
            event_title=ev_title,
            minutes_since_release=minutes_since_release,
            pre_news_price=pre_news_price,
            news_high=news_high,
            news_low=news_low,
            news_range_pts=news_range,
            volatility_ratio=vol_ratio,
            setup_type=setup_type,
            allowed_directions=allowed_dirs,
            trading_permitted=trading_ok,
            anti_chase_distance_atr=chase_ratio,
            summary=summary,
            stability_checks=checks,
        )


class PostNewsPerformanceAuditor:
    """
    Section 7: Independent Post-News Performance Report.
    Identifies real historical US macro shock bars (08:30 ET / 10:00 ET / 14:00 ET with >= 2.1x
    median 15M ATR range) across the 60-day NQ=F dataset and compares:
      - Adaptive 4-Stage Post-News Recovery (Breakout Continuation, News Reversal, Consolidation Breakout)
      - vs. Naive Immediate Resume Baseline (entering immediately after 15m fixed blackout)
    """

    @staticmethod
    def audit_historical_events(candles_15m: List[Candle], spread_pts: float = 1.50, slippage_pts: float = 0.75) -> Dict[str, Any]:
        if len(candles_15m) < 120:
            return {"status": "INSUFFICIENT_DATA", "events_analyzed": 0}

        ind = TechnicalIndicatorsEngine()
        cost = spread_pts + slippage_pts
        event_indices: List[int] = []

        # Detect genuine macro shock release bars during US release hours (12:30-15:00 & 18:00-19:00 UTC)
        for i in range(40, len(candles_15m) - 24):
            bar = candles_15m[i]
            sec = bar.timestamp / 1000.0 if bar.timestamp > 1e11 else float(bar.timestamp)
            dt = datetime.fromtimestamp(sec, tz=timezone.utc)
            in_us_release_window = (
                (dt.hour in (12, 13, 14, 15, 18, 19)) and dt.minute in (0, 30)
            )
            if not in_us_release_window:
                continue
            prev_ranges = sorted([max(1.0, c.high - c.low) for c in candles_15m[i - 30 : i]])
            med = prev_ranges[len(prev_ranges) // 2]
            if (bar.high - bar.low) >= 2.1 * med:
                if not event_indices or (i - event_indices[-1]) >= 12:
                    event_indices.append(i)

        recovery_trades: List[Dict[str, Any]] = []
        naive_trades: List[Dict[str, Any]] = []
        no_trade_events = 0

        for idx in event_indices:
            ev_bar = candles_15m[idx]
            news_high = ev_bar.high
            news_low = ev_bar.low
            news_range = max(10.0, news_high - news_low)
            atr = ind.calc_atr(candles_15m[idx - 30 : idx + 1], 14)

            # 1) Naive Baseline: enters immediately on bar idx+1 in the direction of ev_bar
            naive_dir = "BUY" if ev_bar.close >= ev_bar.open else "SELL"
            nb = candles_15m[idx + 1]
            n_entry = nb.open
            n_sl = (news_low - 5.0) if naive_dir == "BUY" else (news_high + 5.0)
            n_risk = max(15.0, abs(n_entry - n_sl))
            n_tp = (n_entry + 1.8 * n_risk) if naive_dir == "BUY" else (n_entry - 1.8 * n_risk)
            n_res = PostNewsPerformanceAuditor._sim_outcome(candles_15m[idx + 1 : idx + 17], naive_dir, n_entry, n_sl, n_tp, cost)
            naive_trades.append(n_res)

            # 2) Adaptive 4-Stage Recovery: wait >= 2 bars (30m) + volatility stabilization + classify setup
            setup_found = None
            for offset in range(2, 10):
                b = candles_15m[idx + offset]
                b_range = b.high - b.low
                if b_range > 1.8 * atr:
                    continue  # Still unstable (Stage 2)
                # Classify setup
                if b.close > news_high and (b.close - news_high) <= 1.25 * atr:
                    setup_found = ("POST_NEWS_BREAKOUT_CONTINUATION", "BUY", b.close, news_high - max(15.0, 0.5 * atr), offset)
                    break
                if b.close < news_low and (news_low - b.close) <= 1.25 * atr:
                    setup_found = ("POST_NEWS_BREAKOUT_CONTINUATION", "SELL", b.close, news_low + max(15.0, 0.5 * atr), offset)
                    break
                if b.high > news_high and b.close < news_high and b.close < b.open:
                    setup_found = ("POST_NEWS_REVERSAL", "SELL", b.close, b.high + max(10.0, 0.35 * atr), offset)
                    break
                if b.low < news_low and b.close > news_low and b.close > b.open:
                    setup_found = ("POST_NEWS_REVERSAL", "BUY", b.close, b.low - max(10.0, 0.35 * atr), offset)
                    break
                if offset >= 4:
                    tail = candles_15m[idx + offset - 2 : idx + offset + 1]
                    t_hi, t_lo = max(x.high for x in tail), min(x.low for x in tail)
                    if (t_hi - t_lo) <= 0.55 * news_range:
                        c_dir = "BUY" if b.close > (t_hi + t_lo) / 2 else "SELL"
                        c_sl = (t_lo - 10.0) if c_dir == "BUY" else (t_hi + 10.0)
                        setup_found = ("POST_NEWS_CONSOLIDATION_BREAKOUT", c_dir, b.close, c_sl, offset)
                        break

            if not setup_found:
                no_trade_events += 1
                continue

            stype, sdir, sentry, ssl, wait_bars = setup_found
            srisk = max(15.0, abs(sentry - ssl))
            stp = (sentry + 1.8 * srisk) if sdir == "BUY" else (sentry - 1.8 * srisk)
            res = PostNewsPerformanceAuditor._sim_outcome(candles_15m[idx + wait_bars + 1 : idx + wait_bars + 17], sdir, sentry, ssl, stp, cost)
            res["setup_type"] = stype
            res["minutes_to_signal"] = wait_bars * 15
            recovery_trades.append(res)

        def _agg(trades: List[Dict[str, Any]]) -> Dict[str, Any]:
            if not trades:
                return {"trades": 0, "win_rate_pct": 0.0, "net_expectancy_r": 0.0, "avg_mae_r": 0.0, "avg_mfe_r": 0.0}
            wins = [t for t in trades if t["realized_r"] > 0]
            return {
                "trades": len(trades),
                "win_rate_pct": round((len(wins) / len(trades)) * 100.0, 1),
                "net_expectancy_r": round(sum(t["realized_r"] for t in trades) / len(trades), 3),
                "avg_mae_r": round(sum(t["mae_r"] for t in trades) / len(trades), 2),
                "avg_mfe_r": round(sum(t["mfe_r"] for t in trades) / len(trades), 2),
            }

        by_setup = {
            st: _agg([t for t in recovery_trades if t.get("setup_type") == st])
            for st in ("POST_NEWS_BREAKOUT_CONTINUATION", "POST_NEWS_REVERSAL", "POST_NEWS_CONSOLIDATION_BREAKOUT")
        }

        return {
            "status": "OK",
            "events_analyzed": len(event_indices),
            "post_news_signals_generated": len(recovery_trades),
            "no_trade_event_pct": round((no_trade_events / max(1, len(event_indices))) * 100.0, 1),
            "avg_minutes_from_release_to_signal": round(
                sum(t["minutes_to_signal"] for t in recovery_trades) / max(1, len(recovery_trades)), 1
            ) if recovery_trades else 0.0,
            "adaptive_recovery_metrics": _agg(recovery_trades),
            "naive_immediate_resume_baseline": _agg(naive_trades),
            "by_post_news_setup": by_setup,
        }

    @staticmethod
    def _sim_outcome(bars: List[Candle], direction: str, entry: float, sl: float, tp: float, cost: float) -> Dict[str, Any]:
        risk = max(1.0, abs(entry - sl))
        mfe, mae = 0.0, 0.0
        for b in bars:
            if direction == "BUY":
                mfe = max(mfe, (b.high - entry) / risk)
                mae = min(mae, (b.low - entry) / risk)
                if b.low <= sl:
                    return {"realized_r": round(-1.0 - cost / risk, 2), "mfe_r": round(mfe, 2), "mae_r": round(mae, 2)}
                if b.high >= tp:
                    return {"realized_r": round(((tp - entry) - cost) / (risk + cost), 2), "mfe_r": round(mfe, 2), "mae_r": round(mae, 2)}
            else:
                mfe = max(mfe, (entry - b.low) / risk)
                mae = min(mae, (entry - b.high) / risk)
                if b.high >= sl:
                    return {"realized_r": round(-1.0 - cost / risk, 2), "mfe_r": round(mfe, 2), "mae_r": round(mae, 2)}
                if b.low <= tp:
                    return {"realized_r": round(((entry - tp) - cost) / (risk + cost), 2), "mfe_r": round(mfe, 2), "mae_r": round(mae, 2)}
        last = bars[-1].close if bars else entry
        pnl = ((last - entry) if direction == "BUY" else (entry - last)) - cost
        return {"realized_r": round(pnl / (risk + cost), 2), "mfe_r": round(mfe, 2), "mae_r": round(mae, 2)}
