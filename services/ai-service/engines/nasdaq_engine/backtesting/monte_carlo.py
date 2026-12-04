"""
Monte Carlo Simulation Engine.
Reshuffles and perturbs historical trade sequences across 1,000+ randomized trials
to measure statistical stability, 95th/99th percentile maximum drawdown,
and Risk of Ruin distributions.
"""

import random
from typing import List, Dict, Any

class MonteCarloSimulator:
    @staticmethod
    def run_simulation(
        realized_r_list: List[float],
        num_simulations: int = 1000,
        starting_equity_r: float = 50.0,
        ruin_threshold_r: float = 0.0
    ) -> Dict[str, Any]:
        if not realized_r_list or len(realized_r_list) < 5:
            return {
                "simulations_run": 0,
                "median_max_dd_r": 0.0,
                "p95_max_dd_r": 0.0,
                "p99_max_dd_r": 0.0,
                "risk_of_ruin_pct": 0.0,
                "median_ending_r": starting_equity_r
            }

        max_drawdowns: List[float] = []
        ending_equities: List[float] = []
        ruin_count = 0
        n_trades = len(realized_r_list)

        for _ in range(num_simulations):
            # Resample with replacement (bootstrap)
            resampled = [random.choice(realized_r_list) for _ in range(n_trades)]
            equity = starting_equity_r
            peak = starting_equity_r
            max_dd = 0.0
            ruined = False

            for r in resampled:
                equity += r
                if equity > peak:
                    peak = equity
                dd = peak - equity
                if dd > max_dd:
                    max_dd = dd
                if equity <= ruin_threshold_r:
                    ruined = True

            max_drawdowns.append(max_dd)
            ending_equities.append(equity)
            if ruined:
                ruin_count += 1

        max_drawdowns.sort()
        ending_equities.sort()

        idx_50 = int(num_simulations * 0.50)
        idx_95 = int(num_simulations * 0.95)
        idx_99 = int(num_simulations * 0.99)

        return {
            "simulations_run": num_simulations,
            "median_max_dd_r": round(max_drawdowns[idx_50], 2),
            "p95_max_dd_r": round(max_drawdowns[idx_95], 2),
            "p99_max_dd_r": round(max_drawdowns[idx_99], 2),
            "risk_of_ruin_pct": round((ruin_count / num_simulations) * 100.0, 2),
            "median_ending_r": round(ending_equities[idx_50], 2)
        }
