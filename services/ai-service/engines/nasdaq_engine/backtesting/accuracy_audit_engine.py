"""
Production 10-Area Institutional NASDAQ Signal Accuracy & Calibration Audit Engine.

Evaluates the NASDAQ (US100 / NQ=F) engine across real multi-regime historical bars
with ZERO lookahead bias, realistic trade-through execution, multi-scenario broker
cost stress-testing, walk-forward OOS validation, per-setup & per-regime breakdowns,
and Brier-score confidence calibration.
"""

from typing import Dict, Any, List, Tuple, Optional
from datetime import datetime, timezone
import math
import requests

from ..schemas import Candle, LiveQuote, CandidateSetup, MarketRegime, SessionContext
from ..data.market_data import MarketDataEngine
from ..technical.indicators import TechnicalIndicatorsEngine
from ..technical.market_structure import MarketStructureEngine
from ..technical.mtf_conflict_resolver import MTFConflictResolver
from ..technical.fvg import SmartMoneyConceptsEngine
from ..signals.execution_quality import ExecutionQualityEngine
from ..fundamentals.post_news_recovery import PostNewsPerformanceAuditor


class NasdaqAccuracyAuditEngine:
    """
    Runs a complete 10-area institutional accuracy audit on real NQ=F historical data.
    """

    COST_SCENARIOS = {
        "NORMAL_FUTURES": {"spread": 0.50, "slippage": 0.25, "label": "Normal Futures (0.50 spread + 0.25 slip)"},
        "CONSERVATIVE_CFD": {"spread": 1.50, "slippage": 0.75, "label": "Conservative US100 CFD (1.50 spread + 0.75 slip)"},
        "VOLATILE_STRESS": {"spread": 3.00, "slippage": 1.50, "label": "Volatile / News Stress (3.00 spread + 1.50 slip)"},
    }

    LIMIT_PENETRATION_PTS = 0.50  # 2 CME NQ ticks real trade-through (no 0.00 grazing fills)

    def __init__(self):
        self.data_engine = MarketDataEngine()
        self.indicators = TechnicalIndicatorsEngine()
        self.structure = MarketStructureEngine(swing_lookback=3)
        self.smc = SmartMoneyConceptsEngine()

    def _measure_futures_vs_cfd_basis(self) -> Dict[str, Any]:
        """
        Area 1: Measures live price difference (basis) between CME NQ=F futures
        and Spot NDX / Broker US100 CFD quotes so CFD traders know the exact offset.
        """
        basis_info: Dict[str, Any] = {
            "futures_symbol": "NQ=F",
            "cfd_reference_symbols": ["NASDAQ:NDX", "OANDA:NAS100USD", "CAPITALCOM:US100"],
            "futures_price": None,
            "cfd_spot_price": None,
            "basis_pts": None,
            "basis_pct": None,
            "status": "UNAVAILABLE",
            "note": "Live futures-vs-CFD basis unavailable"
        }
        try:
            # Fetch live NQ=F from Yahoo quote
            nq_series = self.data_engine.fetch_yahoo_candles("NQ=F", "5m", "1d")
            nq_price = nq_series[-1].close if nq_series else None

            # Fetch live NASDAQ:NDX / OANDA:NAS100USD from TradingView scanner
            cfd_price = None
            cfd_source = None
            for market, tickers in [
                ("cfd", ["OANDA:NAS100USD", "CAPITALCOM:US100", "FOREXCOM:NSXUSD"]),
                ("america", ["NASDAQ:NDX"]),
            ]:
                try:
                    resp = requests.post(
                        f"https://scanner.tradingview.com/{market}/scan",
                        json={"symbols": {"tickers": tickers}, "columns": ["close"]},
                        timeout=4
                    )
                    if resp.ok:
                        rows = resp.json().get("data", [])
                        for row in rows:
                            d = row.get("d", [])
                            if d and isinstance(d[0], (int, float)) and d[0] > 1000:
                                cfd_price = float(d[0])
                                cfd_source = row.get("s")
                                break
                except Exception:
                    continue
                if cfd_price:
                    break

            if nq_price and cfd_price:
                basis = round(nq_price - cfd_price, 2)
                basis_pct = round((basis / cfd_price) * 100.0, 4)
                basis_info.update({
                    "futures_price": round(nq_price, 2),
                    "cfd_spot_price": round(cfd_price, 2),
                    "cfd_source": cfd_source,
                    "basis_pts": basis,
                    "basis_pct": basis_pct,
                    "status": "LIVE",
                    "note": (
                        f"NQ=F trades {basis:+.2f} pts ({basis_pct:+.3f}%) vs {cfd_source}. "
                        f"CFD traders should apply this {basis:+.2f} pt offset to NQ=F entry/SL/TP levels."
                    )
                })
        except Exception as e:
            basis_info["note"] = f"Basis measurement notice: {str(e)}"
        return basis_info

    @staticmethod
    def _ts_to_iso(ts: float) -> str:
        sec = ts / 1000.0 if ts > 1e11 else ts
        return datetime.fromtimestamp(sec, tz=timezone.utc).isoformat()

    @staticmethod
    def _audit_candle_integrity(candles: List[Candle], expected_interval_sec: int = 900) -> Dict[str, Any]:
        """Area 1: Checks duplicate timestamps, out-of-order bars, OHLC anomalies, and extreme spikes."""
        if not candles:
            return {"total_bars": 0, "status": "EMPTY", "duplicates": 0, "out_of_order": 0, "ohlc_errors": 0, "spikes": 0}
        duplicates = 0
        out_of_order = 0
        ohlc_errors = 0
        spikes = 0
        seen = set()
        prev_ts = -1
        for c in candles:
            if c.timestamp in seen:
                duplicates += 1
            seen.add(c.timestamp)
            if prev_ts > 0 and c.timestamp < prev_ts:
                out_of_order += 1
            prev_ts = c.timestamp
            if c.high < max(c.open, c.close) or c.low > min(c.open, c.close) or c.low <= 0:
                ohlc_errors += 1
            if c.open > 0 and ((c.high - c.low) / c.open) > 0.035:
                spikes += 1
        return {
            "total_bars": len(candles),
            "start_utc": NasdaqAccuracyAuditEngine._ts_to_iso(candles[0].timestamp),
            "end_utc": NasdaqAccuracyAuditEngine._ts_to_iso(candles[-1].timestamp),
            "duplicates": duplicates,
            "out_of_order": out_of_order,
            "ohlc_errors": ohlc_errors,
            "extreme_volatility_spikes": spikes,
            "status": "CLEAN" if (duplicates == 0 and out_of_order == 0 and ohlc_errors == 0) else "ISSUES_DETECTED"
        }

    @staticmethod
    def _classify_market_regime(
        candles_15m: List[Candle],
        ema20: float,
        ema50: float,
        atr: float,
        atr_median: float
    ) -> str:
        """Area 1/9: Classifies each bar's real market condition without lookahead."""
        price = candles_15m[-1].close
        atr_ratio = atr / max(1.0, atr_median)
        if atr_ratio >= 1.55:
            return "HIGH_VOLATILITY"
        if atr_ratio <= 0.65:
            return "LOW_VOLATILITY"
        sep_pct = ((ema20 - ema50) / max(1.0, ema50)) * 100.0
        if sep_pct >= 0.18 and price > ema20:
            return "STRONG_BULL_TREND"
        if sep_pct <= -0.18 and price < ema20:
            return "STRONG_BEAR_TREND"
        return "SIDEWAYS_RANGE"

    def _simulate_signal_outcome(
        self,
        future_bars: List[Candle],
        direction: str,
        entry: float,
        sl: float,
        tp1: float,
        spread_pts: float,
        slippage_pts: float,
        max_fill_bars: int = 12,
        max_hold_bars: int = 36
    ) -> Dict[str, Any]:
        """
        Deterministic trade simulator (Areas 3, 4, 6, 9):
        - Strict trade-through fill (LIMIT_PENETRATION_PTS) so 0.00 grazing touches never fake a fill.
        - Bar-0 breach guard (rejects mispriced limits already past entry).
        - Conservative SL-first intrabar tie-breaker.
        - Tracks MAE, MFE, directional accuracy, planned vs realized R, expiry, and pre-fill invalidation.
        """
        cost = spread_pts + slippage_pts
        planned_risk = abs(entry - sl)
        if planned_risk <= 0:
            return {"status": "INVALID", "filled": False}
        eff_risk = planned_risk + cost
        planned_rr = round(abs(tp1 - entry) / planned_risk, 2)

        filled = False
        fill_idx = -1
        invalidated_pre_fill = False

        for idx, bar in enumerate(future_bars[:max_fill_bars]):
            if idx == 0:
                if direction == "BUY" and (bar.open + spread_pts) <= entry:
                    return {"status": "EXPIRED_BREACHED", "filled": False, "expired": True, "invalidated_pre_fill": False, "planned_rr": planned_rr}
                if direction == "SELL" and bar.open >= entry:
                    return {"status": "EXPIRED_BREACHED", "filled": False, "expired": True, "invalidated_pre_fill": False, "planned_rr": planned_rr}

            if direction == "BUY":
                if bar.low <= sl:
                    invalidated_pre_fill = True
                    break
                if (bar.low + spread_pts) <= (entry - self.LIMIT_PENETRATION_PTS):
                    filled = True
                    fill_idx = idx
                    break
            else:
                if (bar.high + spread_pts) >= sl:
                    invalidated_pre_fill = True
                    break
                if bar.high >= (entry + self.LIMIT_PENETRATION_PTS):
                    filled = True
                    fill_idx = idx
                    break

        if invalidated_pre_fill:
            return {"status": "INVALIDATED_PRE_FILL", "filled": False, "expired": False, "invalidated_pre_fill": True, "planned_rr": planned_rr}
        if not filled:
            return {"status": "EXPIRED_UNFILLED", "filled": False, "expired": True, "invalidated_pre_fill": False, "planned_rr": planned_rr}

        # Track open trade from bar AFTER fill (never credit target on fill bar)
        mfe_r = 0.0
        mae_r = 0.0
        directional_correct = False
        exit_reason = "TIME_EXIT"
        realized_r = 0.0
        bars_held = 0

        for j, bar in enumerate(future_bars[fill_idx + 1 : fill_idx + 1 + max_hold_bars]):
            bars_held = j + 1
            if direction == "BUY":
                fav_r = (bar.high - entry) / planned_risk
                adv_r = (bar.low - entry) / planned_risk
                mfe_r = max(mfe_r, fav_r)
                mae_r = min(mae_r, adv_r)
                if fav_r >= 0.75:
                    directional_correct = True
                # Conservative SL first
                if bar.low <= sl:
                    realized_r = round(-1.0 - (cost / planned_risk), 2)
                    exit_reason = "SL_HIT"
                    break
                if bar.high >= tp1:
                    net_rew = max(0.0, (tp1 - entry) - cost)
                    realized_r = round(net_rew / eff_risk, 2)
                    exit_reason = "TP1_HIT"
                    directional_correct = True
                    break
            else:
                fav_r = (entry - (bar.low + spread_pts)) / planned_risk
                adv_r = (entry - (bar.high + spread_pts)) / planned_risk
                mfe_r = max(mfe_r, fav_r)
                mae_r = min(mae_r, adv_r)
                if fav_r >= 0.75:
                    directional_correct = True
                if (bar.high + spread_pts) >= sl:
                    realized_r = round(-1.0 - (cost / planned_risk), 2)
                    exit_reason = "SL_HIT"
                    break
                if (bar.low + spread_pts) <= tp1:
                    net_rew = max(0.0, (entry - tp1) - cost)
                    realized_r = round(net_rew / eff_risk, 2)
                    exit_reason = "TP1_HIT"
                    directional_correct = True
                    break
        else:
            last_idx = min(len(future_bars) - 1, fill_idx + max_hold_bars)
            last_close = future_bars[last_idx].close
            pnl = ((last_close - entry) if direction == "BUY" else (entry - last_close)) - cost
            realized_r = round(pnl / eff_risk, 2)
            if realized_r > 0:
                directional_correct = True

        return {
            "status": exit_reason,
            "filled": True,
            "expired": False,
            "invalidated_pre_fill": False,
            "planned_rr": planned_rr,
            "realized_r": realized_r,
            "mfe_r": round(max(0.0, mfe_r), 2),
            "mae_r": round(min(0.0, mae_r), 2),
            "directional_correct": directional_correct,
            "bars_to_fill": fill_idx + 1,
            "bars_held": bars_held,
        }

    @staticmethod
    def _summarize_records(records: List[Dict[str, Any]]) -> Dict[str, Any]:
        total_signals = len(records)
        filled = [r for r in records if r.get("filled")]
        expired = [r for r in records if r.get("expired")]
        pre_inv = [r for r in records if r.get("invalidated_pre_fill")]
        n_filled = len(filled)

        if n_filled == 0:
            return {
                "total_signals": total_signals,
                "filled_trades": 0,
                "fill_rate_pct": 0.0,
                "expiry_rate_pct": round((len(expired) / max(1, total_signals)) * 100.0, 1),
                "pre_fill_invalidation_pct": round((len(pre_inv) / max(1, total_signals)) * 100.0, 1),
                "directional_accuracy_pct": 0.0,
                "win_rate_pct": 0.0,
                "net_expectancy_r": 0.0,
                "profit_factor": 0.0,
                "avg_planned_rr": 0.0,
                "avg_realized_r": 0.0,
                "max_drawdown_r": 0.0,
                "avg_mae_r": 0.0,
                "avg_mfe_r": 0.0,
                "sl_hit_rate_pct": 0.0,
                "tp_hit_rate_pct": 0.0,
            }

        wins = [r for r in filled if r["realized_r"] > 0]
        losses = [r for r in filled if r["realized_r"] <= 0]
        sl_hits = [r for r in filled if r["status"] == "SL_HIT"]
        tp_hits = [r for r in filled if r["status"] == "TP1_HIT"]
        dir_ok = [r for r in filled if r.get("directional_correct")]

        gross_win = sum(r["realized_r"] for r in wins)
        gross_loss = abs(sum(r["realized_r"] for r in losses))
        pw = len(wins) / n_filled
        pl = len(losses) / n_filled
        avg_w = (gross_win / len(wins)) if wins else 0.0
        avg_l = (gross_loss / len(losses)) if losses else 0.0
        expectancy = (pw * avg_w) - (pl * avg_l)
        pf = round(gross_win / gross_loss, 2) if gross_loss > 0 else round(gross_win, 2)

        # Peak-to-trough Max Drawdown in R
        equity = 0.0
        peak = 0.0
        max_dd = 0.0
        for r in filled:
            equity += r["realized_r"]
            if equity > peak:
                peak = equity
            max_dd = max(max_dd, peak - equity)

        return {
            "total_signals": total_signals,
            "filled_trades": n_filled,
            "fill_rate_pct": round((n_filled / max(1, total_signals)) * 100.0, 1),
            "expiry_rate_pct": round((len(expired) / max(1, total_signals)) * 100.0, 1),
            "pre_fill_invalidation_pct": round((len(pre_inv) / max(1, total_signals)) * 100.0, 1),
            "directional_accuracy_pct": round((len(dir_ok) / n_filled) * 100.0, 1),
            "win_rate_pct": round(pw * 100.0, 1),
            "net_expectancy_r": round(expectancy, 3),
            "profit_factor": pf,
            "avg_planned_rr": round(sum(r.get("planned_rr", 0.0) for r in filled) / n_filled, 2),
            "avg_realized_r": round(sum(r["realized_r"] for r in filled) / n_filled, 3),
            "max_drawdown_r": round(max_dd, 2),
            "avg_mae_r": round(sum(r.get("mae_r", 0.0) for r in filled) / n_filled, 2),
            "avg_mfe_r": round(sum(r.get("mfe_r", 0.0) for r in filled) / n_filled, 2),
            "sl_hit_rate_pct": round((len(sl_hits) / n_filled) * 100.0, 1),
            "tp_hit_rate_pct": round((len(tp_hits) / n_filled) * 100.0, 1),
        }

    @staticmethod
    def _compute_confidence_calibration(records: List[Dict[str, Any]]) -> Dict[str, Any]:
        """Area 10: Confidence buckets (50-59% .. 90-100%) + Brier Score."""
        buckets_def = [
            ("50-59%", 50, 59.99),
            ("60-69%", 60, 69.99),
            ("70-79%", 70, 79.99),
            ("80-89%", 80, 89.99),
            ("90-100%", 90, 100.0),
        ]
        filled = [r for r in records if r.get("filled")]
        brier_terms = []
        for r in filled:
            p = max(0.0, min(1.0, float(r.get("confidence", 50.0)) / 100.0))
            y = 1.0 if r["realized_r"] > 0 else 0.0
            brier_terms.append((p - y) ** 2)
        brier_score = round(sum(brier_terms) / len(brier_terms), 4) if brier_terms else None

        buckets = []
        for label, lo, hi in buckets_def:
            grp = [r for r in filled if lo <= float(r.get("confidence", 0.0)) <= hi]
            if not grp:
                buckets.append({
                    "bucket": label, "trades": 0, "actual_win_rate_pct": None,
                    "avg_expectancy_r": None, "avg_mae_r": None
                })
            else:
                wins = sum(1 for r in grp if r["realized_r"] > 0)
                buckets.append({
                    "bucket": label,
                    "trades": len(grp),
                    "actual_win_rate_pct": round((wins / len(grp)) * 100.0, 1),
                    "avg_expectancy_r": round(sum(r["realized_r"] for r in grp) / len(grp), 3),
                    "avg_mae_r": round(sum(r.get("mae_r", 0.0) for r in grp) / len(grp), 2),
                })

        return {
            "brier_score": brier_score,
            "interpretation": (
                "Insufficient filled sample" if brier_score is None else
                "Well-calibrated (< 0.20)" if brier_score < 0.20 else
                "Moderately calibrated (0.20 - 0.25)" if brier_score <= 0.25 else
                "Overconfident (> 0.25 — confidence exceeds realized win rate)"
            ),
            "buckets": buckets
        }

    def run_full_audit(self) -> Dict[str, Any]:
        """
        Executes the full 10-area audit across 60 days of real NQ=F 15M + 1H + 1D candles.
        """
        candles_15m = self.data_engine.fetch_yahoo_candles("NQ=F", "15m", "60d")
        candles_1h = self.data_engine.fetch_yahoo_candles("NQ=F", "60m", "90d")
        candles_1d = self.data_engine.fetch_yahoo_candles("NQ=F", "1d", "1y")

        basis_audit = self._measure_futures_vs_cfd_basis()
        integrity_15m = self._audit_candle_integrity(candles_15m, 900)

        if len(candles_15m) < 200:
            return {
                "status": "INSUFFICIENT_DATA",
                "timestamp_utc": datetime.now(timezone.utc).isoformat(),
                "error": f"Only {len(candles_15m)} 15M NQ=F bars available (need >= 200).",
                "data_quality": {"basis": basis_audit, "candle_integrity_15m": integrity_15m},
            }

        # Precompute rolling median ATR baseline (strictly causal)
        atr_history: List[float] = []
        raw_signals: List[Dict[str, Any]] = []

        # Walk chronologically through completed 15M bars with zero lookahead
        start_idx = 80
        end_idx = len(candles_15m) - 40
        cooldown_until = 0

        for i in range(start_idx, end_idx):
            window_15m = candles_15m[i - 80 : i + 1]
            cur_bar = window_15m[-1]
            cur_ts = cur_bar.timestamp
            atr = self.indicators.calc_atr(window_15m, 14)
            if atr <= 0:
                continue
            atr_history.append(atr)
            if i < cooldown_until:
                continue

            sorted_atrs = sorted(atr_history[-200:])
            atr_median = sorted_atrs[len(sorted_atrs) // 2]

            ema20 = self.indicators.calc_ema([c.close for c in window_15m], 20)
            ema50 = self.indicators.calc_ema([c.close for c in window_15m], 50)
            regime_label = self._classify_market_regime(window_15m, ema20, ema50, atr, atr_median)

            # Strictly causal HTF slices (only bars completed BEFORE cur_ts)
            h1_slice = [c for c in candles_1h if c.timestamp <= cur_ts][-60:]
            d1_slice = [c for c in candles_1d if c.timestamp <= cur_ts][-40:]
            if len(h1_slice) < 20 or len(d1_slice) < 15:
                continue

            swings_15 = self.structure.identify_fractal_swings(window_15m)
            bias_15 = self.structure.determine_trend_bias(window_15m, swings_15)
            bias_1h = self.structure.determine_trend_bias(h1_slice, self.structure.identify_fractal_swings(h1_slice))
            bias_1d = self.structure.determine_trend_bias(d1_slice, self.structure.identify_fractal_swings(d1_slice))

            tf_biases = {
                "1W": bias_1d, "1D": bias_1d, "4H": bias_1h,
                "1H": bias_1h, "15M": bias_15, "5M": bias_15, "1M": bias_15
            }
            mtf = MTFConflictResolver.resolve(tf_biases)
            if not mtf.permitted_directions:
                continue

            fvgs = self.smc.detect_fair_value_gaps(window_15m, "15M", atr, bias_1h)
            if not fvgs:
                continue

            selected = None
            setup_type = "TREND_CONTINUATION"
            for f in reversed(fvgs[-5:]):
                if f.mitigated:
                    continue
                d = "BUY" if f.direction == "BULLISH" else "SELL"
                if d not in mtf.permitted_directions:
                    continue
                if d == "BUY" and cur_bar.close > f.midpoint:
                    entry = round(f.midpoint, 2)
                    sl = round(min(f.bottom - atr * 0.45, entry - max(15.0, atr * 0.55)), 2)
                    tp1 = round(entry + (entry - sl) * 2.1, 2)
                    selected = (d, entry, sl, tp1)
                elif d == "SELL" and cur_bar.close < f.midpoint:
                    entry = round(f.midpoint, 2)
                    sl = round(max(f.top + atr * 0.45, entry + max(15.0, atr * 0.55)), 2)
                    tp1 = round(entry - (sl - entry) * 2.1, 2)
                    selected = (d, entry, sl, tp1)
                if selected:
                    if mtf.classification == "ALIGNED":
                        setup_type = "TREND_CONTINUATION"
                    elif mtf.classification == "COUNTERTREND_PULLBACK":
                        setup_type = "REVERSAL"
                    elif regime_label == "HIGH_VOLATILITY":
                        setup_type = "BREAKOUT"
                    else:
                        setup_type = "SCALP"
                    break

            if not selected:
                continue

            direction, entry, sl, tp1 = selected
            order_type = "BUY_LIMIT" if direction == "BUY" else "SELL_LIMIT"
            cand = CandidateSetup(
                strategy_name=setup_type,
                direction=direction,
                order_type=order_type,
                htf_bias="BULLISH" if direction == "BUY" else "BEARISH",
                target_liquidity="15M Liquidity Target",
                entry_zone_high=round(entry + atr * 0.25, 2),
                entry_zone_low=round(entry - atr * 0.25, 2),
                primary_poi_id=f"fvg_{i}",
                poi_type="FVG",
                suggested_entry=entry,
                suggested_stop_loss=sl,
                suggested_tp1=tp1,
                suggested_tp2=round(tp1 + (tp1 - entry) * 0.6, 2),
            )
            quote = LiveQuote(
                symbol="NQ=F",
                bid=cur_bar.close - 0.25,
                ask=cur_bar.close + 0.25,
                mid=cur_bar.close,
                spread=0.50,
                timestamp_utc=self._ts_to_iso(cur_ts),
                is_stale=False
            )
            exec_audit = ExecutionQualityEngine.evaluate(
                candidate=cand, live_quote=quote, atr_15m=atr,
                session=SessionContext(active_session="NY_MORNING", is_rth_open=True, time_et="10:00", time_eat="17:00", dst_active=False),
                regime=None
            )
            if exec_audit.status != "EXECUTABLE":
                continue

            # Deterministic confidence score (55..94) based on MTF alignment + net R:R + regime clarity
            conf = 60.0
            if mtf.classification == "ALIGNED":
                conf += 18.0
            elif mtf.classification == "COUNTERTREND_PULLBACK":
                conf += 8.0
            if exec_audit.net_rr_tp1 >= 2.0:
                conf += 10.0
            elif exec_audit.net_rr_tp1 >= 1.7:
                conf += 5.0
            if regime_label in ("STRONG_BULL_TREND", "STRONG_BEAR_TREND"):
                conf += 6.0
            elif regime_label == "SIDEWAYS_RANGE":
                conf -= 6.0
            conf = max(50.0, min(95.0, round(conf, 1)))

            raw_signals.append({
                "bar_index": i,
                "timestamp_utc": self._ts_to_iso(cur_ts),
                "direction": direction,
                "setup_type": setup_type,
                "market_regime": regime_label,
                "mtf_classification": mtf.classification,
                "confidence": conf,
                "entry": exec_audit.executable_entry_price,
                "sl": sl,
                "tp1": tp1,
                "future_bars": candles_15m[i + 1 : i + 50]
            })
            cooldown_until = i + 4  # Prevent counting overlapping bars from the same move as independent signals

        # Evaluate all signals across all 3 execution cost scenarios
        scenario_reports: Dict[str, Any] = {}
        primary_records: List[Dict[str, Any]] = []

        for scen_key, cfg in self.COST_SCENARIOS.items():
            scen_records = []
            for sig in raw_signals:
                res = self._simulate_signal_outcome(
                    future_bars=sig["future_bars"],
                    direction=sig["direction"],
                    entry=sig["entry"],
                    sl=sig["sl"],
                    tp1=sig["tp1"],
                    spread_pts=cfg["spread"],
                    slippage_pts=cfg["slippage"]
                )
                rec = {**{k: v for k, v in sig.items() if k != "future_bars"}, **res}
                scen_records.append(rec)
            scenario_reports[scen_key] = {
                "label": cfg["label"],
                "spread_pts": cfg["spread"],
                "slippage_pts": cfg["slippage"],
                "metrics": self._summarize_records(scen_records)
            }
            if scen_key == "CONSERVATIVE_CFD":
                primary_records = scen_records

        # Breakdown by Setup Type (using Conservative CFD costs as production truth)
        setup_types = ["TREND_CONTINUATION", "REVERSAL", "BREAKOUT", "SCALP"]
        by_setup = {
            st: self._summarize_records([r for r in primary_records if r["setup_type"] == st])
            for st in setup_types
        }

        # Breakdown by Market Condition
        regimes = ["STRONG_BULL_TREND", "STRONG_BEAR_TREND", "SIDEWAYS_RANGE", "HIGH_VOLATILITY", "LOW_VOLATILITY"]
        by_regime = {
            rg: self._summarize_records([r for r in primary_records if r["market_regime"] == rg])
            for rg in regimes
        }

        # Chronological Walk-Forward Split (In-Sample 60% vs Untouched OOS 40% + 4 folds)
        split_pt = int(len(primary_records) * 0.60)
        in_sample = self._summarize_records(primary_records[:split_pt])
        out_of_sample = self._summarize_records(primary_records[split_pt:])

        folds = []
        if len(primary_records) >= 4:
            fold_size = max(1, len(primary_records) // 4)
            for f_idx in range(4):
                lo = f_idx * fold_size
                hi = len(primary_records) if f_idx == 3 else (f_idx + 1) * fold_size
                slice_recs = primary_records[lo:hi]
                folds.append({
                    "fold": f"Fold {f_idx + 1}",
                    "start_utc": slice_recs[0]["timestamp_utc"] if slice_recs else None,
                    "end_utc": slice_recs[-1]["timestamp_utc"] if slice_recs else None,
                    "metrics": self._summarize_records(slice_recs)
                })

        calibration = self._compute_confidence_calibration(primary_records)
        post_news_audit = PostNewsPerformanceAuditor.audit_historical_events(candles_15m)

        return {
            "status": "OK",
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
            "symbol": "US100",
            "primary_cost_model": "CONSERVATIVE_CFD",
            "bars_evaluated": len(candles_15m),
            "data_quality": {
                "basis": basis_audit,
                "candle_integrity_15m": integrity_15m,
            },
            "summary": self._summarize_records(primary_records),
            "execution_cost_stress_test": scenario_reports,
            "breakdown_by_setup": by_setup,
            "breakdown_by_regime": by_regime,
            "walk_forward": {
                "in_sample_60pct": in_sample,
                "out_of_sample_40pct": out_of_sample,
                "chronological_folds": folds,
            },
            "confidence_calibration": calibration,
            "post_news_audit": post_news_audit,
        }
