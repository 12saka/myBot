"""
Performance Metrics & Expectancy Ledger.
Calculates statistical metrics across strategy runs:
Win Rate, Profit Factor, Expectancy (R), Max Drawdown, Average R:R, and session breakdowns.
"""

from typing import List, Dict, Any

class PerformanceMetricsCalculator:
    @staticmethod
    def calculate_summary(trades: List[Dict[str, Any]]) -> Dict[str, Any]:
        filled_trades = [t for t in trades if t.get("filled", False)]
        if not filled_trades:
            return {
                "total_trades": len(trades),
                "filled_trades": 0,
                "win_rate_pct": 0.0,
                "profit_factor": 0.0,
                "expectancy_r": 0.0,
                "max_drawdown_r": 0.0,
                "net_profit_r": 0.0
            }

        wins = [t for t in filled_trades if t.get("realized_r", 0.0) > 0]
        losses = [t for t in filled_trades if t.get("realized_r", 0.0) < 0]
        scratches = [t for t in filled_trades if t.get("realized_r", 0.0) == 0]

        total_gain_r = sum(t["realized_r"] for t in wins)
        total_loss_r = abs(sum(t["realized_r"] for t in losses))

        win_rate = (len(wins) / len(filled_trades)) * 100.0 if filled_trades else 0.0
        profit_factor = (total_gain_r / total_loss_r) if total_loss_r > 0 else (total_gain_r if total_gain_r > 0 else 1.0)
        net_profit_r = total_gain_r - total_loss_r
        expectancy_r = net_profit_r / len(filled_trades) if filled_trades else 0.0

        # Max Drawdown in R
        running_r = 0.0
        peak_r = 0.0
        max_dd_r = 0.0

        for t in filled_trades:
            running_r += t.get("realized_r", 0.0)
            if running_r > peak_r:
                peak_r = running_r
            dd = peak_r - running_r
            if dd > max_dd_r:
                max_dd_r = dd

        return {
            "total_trades": len(trades),
            "filled_trades": len(filled_trades),
            "wins_count": len(wins),
            "losses_count": len(losses),
            "breakeven_count": len(scratches),
            "win_rate_pct": round(win_rate, 1),
            "profit_factor": round(profit_factor, 2),
            "expectancy_r": round(expectancy_r, 2),
            "net_profit_r": round(net_profit_r, 2),
            "max_drawdown_r": round(max_dd_r, 2)
        }
