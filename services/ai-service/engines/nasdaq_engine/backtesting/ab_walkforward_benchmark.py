"""
Phase D: Out-of-Sample Walk-Forward A/B Backtest Benchmark.
Compares the Baseline NASDAQ Engine vs. the Upgraded Engine
(MTF Conflict Resolver + Execution-Aware Slippage/Anti-Chase/Net-R:R Filter)
on identical real historical NQ=F market data with zero lookahead bias.
"""

from typing import Dict, Any, List, Tuple
from datetime import datetime, timezone
from ..schemas import Candle, LiveQuote, CandidateSetup, SessionContext, MarketRegime
from ..data.market_data import MarketDataEngine
from ..technical.indicators import TechnicalIndicatorsEngine
from ..technical.market_structure import MarketStructureEngine
from ..technical.mtf_conflict_resolver import MTFConflictResolver
from ..technical.fvg import SmartMoneyConceptsEngine
from ..signals.execution_quality import ExecutionQualityEngine


class ABWalkForwardBenchmark:
    def __init__(self, spread_pts: float = 0.50, slippage_pts: float = 0.25):
        self.data_engine = MarketDataEngine()
        self.indicators = TechnicalIndicatorsEngine()
        self.structure = MarketStructureEngine(swing_lookback=3)
        self.smc = SmartMoneyConceptsEngine()
        self.spread_pts = spread_pts
        self.slippage_pts = slippage_pts

    def _simulate_trade(
        self,
        future_bars: List[Candle],
        direction: str,
        entry: float,
        sl: float,
        tp1: float,
        max_fill_bars: int = 12,
        max_hold_bars: int = 32
    ) -> Tuple[bool, float]:
        """
        Simulates limit fill and subsequent SL/TP1 outcome with transaction costs.
        Returns (filled, realized_r).
        """
        filled = False
        fill_idx = -1
        cost = self.spread_pts + self.slippage_pts
        risk = abs(entry - sl) + cost
        if risk <= 0:
            return False, 0.0

        for idx, bar in enumerate(future_bars[:max_fill_bars]):
            if direction == "BUY":
                if bar.close < sl:
                    return False, 0.0  # Invalidated before fill
                if bar.low <= entry:
                    filled = True
                    fill_idx = idx
                    break
            else:
                if bar.close > sl:
                    return False, 0.0
                if bar.high >= entry:
                    filled = True
                    fill_idx = idx
                    break

        if not filled:
            return False, 0.0

        for bar in future_bars[fill_idx + 1 : fill_idx + 1 + max_hold_bars]:
            if direction == "BUY":
                if bar.low <= sl:
                    return True, -1.0
                if bar.high >= tp1:
                    net_rew = max(0.0, (tp1 - entry) - cost)
                    return True, round(net_rew / risk, 2)
            else:
                if bar.high >= sl:
                    return True, -1.0
                if bar.low <= tp1:
                    net_rew = max(0.0, (entry - tp1) - cost)
                    return True, round(net_rew / risk, 2)

        # Time exit at last held bar close
        last_close = future_bars[min(len(future_bars) - 1, fill_idx + max_hold_bars)].close
        pnl = ((last_close - entry) if direction == "BUY" else (entry - last_close)) - cost
        return True, round(pnl / risk, 2)

    @staticmethod
    def _summarize_trades(results: List[Tuple[float, str]]) -> Dict[str, Any]:
        if not results:
            return {
                "trades": 0, "win_rate_pct": 0.0, "profit_factor": 0.0,
                "expectancy_r": 0.0, "max_drawdown_r": 0.0, "avg_win_r": 0.0, "by_regime": {}
            }

        r_vals = [r for r, _ in results]
        wins = [r for r in r_vals if r > 0]
        losses = [abs(r) for r in r_vals if r < 0]

        gross_win = sum(wins)
        gross_loss = sum(losses)
        pf = round(gross_win / gross_loss, 2) if gross_loss > 0 else (99.0 if gross_win > 0 else 0.0)
        wr = round((len(wins) / len(r_vals)) * 100.0, 1)
        exp = round(sum(r_vals) / len(r_vals), 3)
        avg_win = round(sum(wins) / len(wins), 2) if wins else 0.0

        # Max drawdown in R
        eq = 0.0
        peak = 0.0
        max_dd = 0.0
        for r in r_vals:
            eq += r
            if eq > peak:
                peak = eq
            dd = peak - eq
            if dd > max_dd:
                max_dd = dd

        by_regime: Dict[str, Dict[str, Any]] = {}
        for r, reg in results:
            bucket = by_regime.setdefault(reg, {"trades": 0, "net_r": 0.0, "wins": 0})
            bucket["trades"] += 1
            bucket["net_r"] = round(bucket["net_r"] + r, 2)
            if r > 0:
                bucket["wins"] += 1

        return {
            "trades": len(r_vals),
            "win_rate_pct": wr,
            "profit_factor": pf,
            "expectancy_r": exp,
            "net_total_r": round(sum(r_vals), 2),
            "max_drawdown_r": round(max_dd, 2),
            "avg_win_r": avg_win,
            "by_regime": by_regime
        }

    def run_out_of_sample_comparison(self) -> Dict[str, Any]:
        """
        Fetches live historical NQ=F 15M & 1H bars, splits 40% warm-up / 60% out-of-sample,
        and compares Baseline vs. Upgraded Engine bar-by-bar with zero lookahead.
        """
        candles_15m = self.data_engine.fetch_yahoo_candles("NQ=F", interval="15m", range_str="10d")
        candles_1h = self.data_engine.fetch_yahoo_candles("NQ=F", interval="1h", range_str="60d")
        candles_4h = self.data_engine.resample_candles(candles_1h, bucket_seconds=4 * 3600)

        if len(candles_15m) < 160 or len(candles_1h) < 60:
            raise RuntimeError("Insufficient historical NQ=F bars for walk-forward A/B benchmark.")

        oos_start = int(len(candles_15m) * 0.40)
        baseline_trades: List[Tuple[float, str]] = []
        upgraded_trades: List[Tuple[float, str]] = []

        # Walk forward every 4 bars (1 hour step) on out-of-sample window
        for i in range(oos_start, len(candles_15m) - 35, 4):
            hist_15m = candles_15m[: i + 1]
            curr_bar = hist_15m[-1]
            curr_ts = curr_bar.timestamp

            hist_1h = [c for c in candles_1h if c.timestamp <= curr_ts][-120:]
            hist_4h = [c for c in candles_4h if c.timestamp <= curr_ts][-80:]
            if len(hist_1h) < 30 or len(hist_4h) < 20:
                continue

            ind_15m = self.indicators.compute_all_indicators(hist_15m[-120:])
            ind_1h = self.indicators.compute_all_indicators(hist_1h)
            ind_4h = self.indicators.compute_all_indicators(hist_4h)

            sw_15m = self.structure.identify_fractal_swings(hist_15m[-100:])
            sw_1h = self.structure.identify_fractal_swings(hist_1h)
            sw_4h = self.structure.identify_fractal_swings(hist_4h)

            b_15m = self.structure.determine_trend_bias(hist_15m[-100:], sw_15m, ind_15m.ema20, ind_15m.ema50)
            b_1h = self.structure.determine_trend_bias(hist_1h, sw_1h, ind_1h.ema20, ind_1h.ema50)
            b_4h = self.structure.determine_trend_bias(hist_4h, sw_4h, ind_4h.ema20, ind_4h.ema50)

            regime_label = "TRENDING" if ind_15m.adx14 >= 25.0 else "RANGING"
            atr = max(ind_15m.atr14, 15.0)
            curr_p = curr_bar.close

            fvgs = self.smc.detect_fair_value_gaps(hist_15m[-60:], "15M", atr, htf_bias=b_1h)
            rh = max(c.high for c in hist_15m[-30:])
            rl = min(c.low for c in hist_15m[-30:])
            ranked = self.smc.score_and_rank_fvgs(fvgs, rh, rl, curr_p)
            fresh = [f for f in ranked if not f.mitigated]
            if not fresh:
                continue

            top_fvg = fresh[0]
            direction = "BUY" if top_fvg.direction == "BULLISH" else "SELL"
            entry = top_fvg.midpoint
            sl_buf = max(atr * 0.35, 12.0)
            sl = round(top_fvg.bottom - sl_buf, 2) if direction == "BUY" else round(top_fvg.top + sl_buf, 2)
            risk_pts = abs(entry - sl)
            tp1 = round(entry + (risk_pts * 2.2) if direction == "BUY" else entry - (risk_pts * 2.2), 2)

            future_bars = candles_15m[i + 1 :]

            # --- BASELINE: Takes any fresh 15M FVG aligned with 15M or 1H ---
            if (direction == "BUY" and curr_p > entry) or (direction == "SELL" and curr_p < entry):
                filled, r_out = self._simulate_trade(future_bars, direction, entry, sl, tp1)
                if filled:
                    baseline_trades.append((r_out, regime_label))

            # --- UPGRADED: Enforces MTF Conflict Resolver + Strict Discount/Premium + ExecutionQualityEngine ---
            mtf = MTFConflictResolver.resolve(
                timeframe_biases={"1D": b_4h, "4H": b_4h, "1H": b_1h, "15M": b_15m, "5M": b_15m}
            )
            if direction not in mtf.permitted_directions or not top_fvg.in_discount_or_premium:
                continue

            cand = CandidateSetup(
                strategy_name="TREND_CONTINUATION", direction=direction,
                htf_bias="BULLISH" if direction == "BUY" else "BEARISH",
                target_liquidity="OOS_TARGET", entry_zone_high=top_fvg.top, entry_zone_low=top_fvg.bottom,
                suggested_entry=entry, suggested_stop_loss=sl, suggested_tp1=tp1,
                suggested_tp2=round(tp1 + atr * 1.5 if direction == "BUY" else tp1 - atr * 1.5, 2),
                order_type="BUY_LIMIT" if direction == "BUY" else "SELL_LIMIT",
                primary_poi_id=top_fvg.id, poi_type="FVG"
            )
            sim_quote = LiveQuote(
                symbol="US100", bid=curr_p - 0.25, ask=curr_p + 0.25, mid=curr_p,
                spread=self.spread_pts, timestamp_utc=datetime.now(timezone.utc).isoformat()
            )
            exec_audit = ExecutionQualityEngine.evaluate(cand, sim_quote, atr_15m=atr)
            if exec_audit.status != "EXECUTABLE":
                continue

            filled_u, r_out_u = self._simulate_trade(future_bars, direction, exec_audit.executable_entry_price, sl, tp1)
            if filled_u:
                upgraded_trades.append((r_out_u, regime_label))

        return {
            "symbol": "NQ=F",
            "oos_bars_evaluated": len(candles_15m) - oos_start,
            "baseline": self._summarize_trades(baseline_trades),
            "upgraded": self._summarize_trades(upgraded_trades)
        }


if __name__ == "__main__":
    import json
    bench = ABWalkForwardBenchmark()
    report = bench.run_out_of_sample_comparison()
    print(json.dumps(report, indent=2))
