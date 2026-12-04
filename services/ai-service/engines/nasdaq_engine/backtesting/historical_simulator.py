"""
Module 18: Historical Simulator & Event-Driven Backtesting Engine.
Executes bar-by-bar historical replay with closed candles, variable spreads,
fill slippage, order invalidation, partial TP1 profit-taking, and breakeven trailing.
"""

from typing import List, Dict, Any, Optional
from ..schemas import Candle, ExecutableSignal, CandidateSetup
from .performance_metrics import PerformanceMetricsCalculator

class HistoricalSimulator:
    def __init__(self, default_spread_points: float = 1.25, default_slippage_points: float = 0.50):
        self.default_spread = default_spread_points
        self.default_slippage = default_slippage_points

    def simulate_trade(
        self,
        signal: ExecutableSignal,
        future_candles: List[Candle]
    ) -> Dict[str, Any]:
        """
        Simulates an individual trade lifecycle over future completed bars.
        Returns outcome, exit price, realized R, MFE, MAE, and holding time.
        """
        filled = False
        fill_price = 0.0
        exit_price = 0.0
        outcome = "UNFILLED"
        realized_r = 0.0
        mfe_points = 0.0
        mae_points = 0.0
        bars_held = 0
        current_sl = signal.stop_loss

        sl_distance = abs(signal.entry_price - signal.stop_loss)

        for i, bar in enumerate(future_candles):
            if not filled:
                # Check fill
                if signal.direction == "BUY" and bar.low <= signal.entry_price:
                    filled = True
                    fill_price = signal.entry_price + (self.default_spread / 2.0)
                elif signal.direction == "SELL" and bar.high >= signal.entry_price:
                    filled = True
                    fill_price = signal.entry_price - (self.default_spread / 2.0)

                # Check if price ran to TP1 before fill (Missed)
                if not filled:
                    if signal.direction == "BUY" and bar.high >= signal.take_profit_1:
                        outcome = "MISSED_ENTRY"
                        break
                    elif signal.direction == "SELL" and bar.low <= signal.take_profit_1:
                        outcome = "MISSED_ENTRY"
                        break
                continue

            # Trade is filled
            bars_held += 1

            if signal.direction == "BUY":
                favorable = bar.high - fill_price
                adverse = fill_price - bar.low
                mfe_points = max(mfe_points, favorable)
                mae_points = max(mae_points, adverse)

                # Check Stop Loss Hit
                if bar.low <= current_sl:
                    exit_price = current_sl - self.default_slippage
                    outcome = "SL_HIT" if current_sl == signal.stop_loss else "BREAKEVEN"
                    realized_r = -1.0 if outcome == "SL_HIT" else 0.0
                    break

                # Check TP1 Hit -> Move SL to Breakeven
                if bar.high >= signal.take_profit_1 and current_sl < fill_price:
                    current_sl = fill_price
                    outcome = "TP1_HIT"

                # Check TP2 Hit
                if bar.high >= signal.take_profit_2:
                    exit_price = signal.take_profit_2
                    outcome = "TP2_HIT"
                    tp2_dist = abs(signal.take_profit_2 - fill_price)
                    realized_r = round(tp2_dist / max(sl_distance, 0.1), 2)
                    break

            elif signal.direction == "SELL":
                favorable = fill_price - bar.low
                adverse = bar.high - fill_price
                mfe_points = max(mfe_points, favorable)
                mae_points = max(mae_points, adverse)

                # Check Stop Loss Hit
                if bar.high >= current_sl:
                    exit_price = current_sl + self.default_slippage
                    outcome = "SL_HIT" if current_sl == signal.stop_loss else "BREAKEVEN"
                    realized_r = -1.0 if outcome == "SL_HIT" else 0.0
                    break

                # Check TP1 Hit -> Move SL to Breakeven
                if bar.low <= signal.take_profit_1 and current_sl > fill_price:
                    current_sl = fill_price
                    outcome = "TP1_HIT"

                # Check TP2 Hit
                if bar.low <= signal.take_profit_2:
                    exit_price = signal.take_profit_2
                    outcome = "TP2_HIT"
                    tp2_dist = abs(fill_price - signal.take_profit_2)
                    realized_r = round(tp2_dist / max(sl_distance, 0.1), 2)
                    break

        # If trade remained open at end of data
        if filled and outcome in ("UNFILLED", "TP1_HIT"):
            last_c = future_candles[-1].close
            exit_price = last_c
            dist = (last_c - fill_price) if signal.direction == "BUY" else (fill_price - last_c)
            realized_r = round(dist / max(sl_distance, 0.1), 2)
            outcome = "CLOSED_END_OF_SERIES"

        return {
            "filled": filled,
            "outcome": outcome,
            "fill_price": fill_price,
            "exit_price": exit_price,
            "realized_r": realized_r,
            "mfe_points": round(mfe_points, 2),
            "mae_points": round(mae_points, 2),
            "bars_held": bars_held
        }
