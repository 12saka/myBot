"""
Upgrade 3: Execution-Aware Signal Generation Engine.
Validates whether a theoretically strong setup can actually be entered,
protected, and closed profitably under live Bid/Ask, spread, slippage,
broker tick/stop constraints, and anti-chase entry distance rules.
"""

from typing import Dict, Any, Optional, List
from ..schemas import (
    CandidateSetup, LiveQuote, SessionContext, MarketRegime, ExecutionQualityAudit
)
from ..config import CONTRACT_SPEC, DATA_VALIDATION_RULES


class ExecutionQualityEngine:
    MAX_LIMIT_CHASE_ATR = 1.50
    FRONT_RUN_TP1_PCT = 0.85

    @staticmethod
    def snap_to_tick(price: float, tick_size: float = 0.25) -> float:
        if tick_size <= 0:
            return round(price, 2)
        return round(round(price / tick_size) * tick_size, 2)

    @staticmethod
    def estimate_slippage_pts(session: Optional[SessionContext], regime: Optional[MarketRegime]) -> float:
        """
        Deterministically estimates expected execution slippage in index points
        based on live session liquidity and volatility tier.
        """
        base = 0.25  # 1 CME NQ tick in normal RTH
        if regime and regime.volatility_tier == "EXTREME":
            base += 0.50
        elif regime and regime.volatility_tier == "HIGH":
            base += 0.25

        if session:
            sess = session.active_session
            if "ORB" in sess or "OPEN" in sess:
                base += 0.25
            elif "ASIAN" in sess or "ROLLOVER" in sess or "CLOSED" in sess:
                base += 0.25

        return round(base, 2)

    @classmethod
    def evaluate(
        cls,
        candidate: CandidateSetup,
        live_quote: LiveQuote,
        atr_15m: float,
        session: Optional[SessionContext] = None,
        regime: Optional[MarketRegime] = None,
        contract_spec: Optional[Dict[str, Any]] = None
    ) -> ExecutionQualityAudit:
        spec = contract_spec or CONTRACT_SPEC
        tick_size = float(spec.get("tick_size", 0.25))
        rejections: List[str] = []
        expired = False

        # 1. Actual Executable Entry Price (Ask for MARKET_BUY, Bid for MARKET_SELL, tick-snapped Limit otherwise)
        if candidate.order_type == "MARKET_BUY":
            exec_entry = cls.snap_to_tick(live_quote.ask, tick_size)
        elif candidate.order_type == "MARKET_SELL":
            exec_entry = cls.snap_to_tick(live_quote.bid, tick_size)
        else:
            exec_entry = cls.snap_to_tick(candidate.suggested_entry, tick_size)

        sl_price = cls.snap_to_tick(candidate.suggested_stop_loss, tick_size)
        tp1_price = cls.snap_to_tick(candidate.suggested_tp1, tick_size)

        # 2. Spread & Quote Freshness
        spread = round(max(0.0, live_quote.spread), 2)
        sess_name = session.active_session if session else "NY_MORNING"
        max_spread = (
            DATA_VALIDATION_RULES.get("max_spread_overnight_session", 5.0)
            if ("ASIAN" in sess_name or "ROLLOVER" in sess_name)
            else DATA_VALIDATION_RULES.get("max_spread_normal_session", 2.50)
        )
        if live_quote.is_stale:
            rejections.append("Live quote is stale — execution blocked")
        if spread > max_spread:
            rejections.append(f"Spread {spread:.2f} pts exceeds session max {max_spread:.2f} pts")

        # 3. Slippage & Total Transaction Cost
        slippage = cls.estimate_slippage_pts(session, regime)
        total_cost = round(spread + slippage, 2)

        # 4. Anti-Chase Entry Distance & Front-Run Check
        current_p = live_quote.mid
        entry_dist_pts = round(abs(current_p - exec_entry), 2)
        safe_atr = max(atr_15m, 10.0)
        entry_dist_atr = round(entry_dist_pts / safe_atr, 2)

        if candidate.order_type in ("BUY_LIMIT", "SELL_LIMIT"):
            # Strict limit-side guard: BUY_LIMIT must sit below live Ask; SELL_LIMIT must sit above live Bid
            if candidate.order_type == "BUY_LIMIT" and live_quote.ask <= exec_entry + tick_size:
                expired = True
                rejections.append(
                    f"ENTRY INVALID — BUY_LIMIT ({exec_entry:.2f}) is at or above live Ask ({live_quote.ask:.2f}); cannot place pending pullback limit"
                )
            elif candidate.order_type == "SELL_LIMIT" and live_quote.bid >= exec_entry - tick_size:
                expired = True
                rejections.append(
                    f"ENTRY INVALID — SELL_LIMIT ({exec_entry:.2f}) is at or below live Bid ({live_quote.bid:.2f}); cannot place pending pullback limit"
                )

            if entry_dist_atr > cls.MAX_LIMIT_CHASE_ATR:
                expired = True
                rejections.append(
                    f"ENTRY EXPIRED — Price moved {entry_dist_pts:.1f} pts ({entry_dist_atr:.2f}x ATR > {cls.MAX_LIMIT_CHASE_ATR}x) from limit entry; do not chase"
                )

            # Front-run check: did price already travel >= 85% of entry -> TP1 without filling?
            total_tp_dist = abs(tp1_price - exec_entry)
            if total_tp_dist > 0:
                progress = (current_p - exec_entry) if candidate.direction == "BUY" else (exec_entry - current_p)
                if progress / total_tp_dist >= cls.FRONT_RUN_TP1_PCT:
                    expired = True
                    rejections.append("ENTRY EXPIRED — Price already ran >= 85% toward TP1 without filling limit")

        # 5. Structural & Broker Stop-Loss Constraints
        stop_dist_pts = round(abs(exec_entry - sl_price), 2)
        min_stop = max(15.0, round(safe_atr * 0.45, 2))
        max_stop = max(250.0, round(safe_atr * 4.5, 2))
        if stop_dist_pts < min_stop:
            rejections.append(f"Stop distance {stop_dist_pts:.1f} pts below minimum {min_stop:.1f} pts")
        elif stop_dist_pts > max_stop:
            rejections.append(f"Stop distance {stop_dist_pts:.1f} pts exceeds maximum {max_stop:.1f} pts")

        # 6. Gross vs. Net Risk-to-Reward After Spread + Slippage Costs
        gross_reward = abs(tp1_price - exec_entry)
        gross_rr = round(gross_reward / max(stop_dist_pts, 1.0), 2)
        net_reward = max(0.0, gross_reward - total_cost)
        net_risk = stop_dist_pts + total_cost
        net_rr = round(net_reward / max(net_risk, 1.0), 2)

        min_net_rr = 1.65 if candidate.strategy_name == "ORB_BREAKOUT" else (
            2.0 if candidate.strategy_name == "INSTITUTIONAL_SWING" else 1.80
        )
        if net_rr < min_net_rr:
            rejections.append(
                f"Net R:R after costs (1:{net_rr:.2f}, cost={total_cost:.2f} pts) below required 1:{min_net_rr:.2f}"
            )

        # 7. Compute Execution Quality Score (0-100)
        score = 100.0
        score -= min(30.0, spread * 8.0)
        score -= min(20.0, slippage * 15.0)
        score -= min(25.0, entry_dist_atr * 12.0)
        if net_rr < 2.0:
            score -= (2.0 - net_rr) * 15.0
        exec_score = round(max(0.0, min(100.0, score)), 1)

        if expired:
            status = "EXPIRED"
        elif len(rejections) > 0:
            status = "REJECTED"
        elif exec_score < 65.0:
            status = "DEGRADED"
        else:
            status = "EXECUTABLE"

        return ExecutionQualityAudit(
            status=status,
            executable_entry_price=exec_entry,
            live_spread_pts=spread,
            expected_slippage_pts=slippage,
            total_cost_pts=total_cost,
            entry_distance_pts=entry_dist_pts,
            entry_distance_atr=entry_dist_atr,
            stop_distance_pts=stop_dist_pts,
            gross_rr_tp1=gross_rr,
            net_rr_tp1=net_rr,
            execution_score=exec_score,
            rejection_reasons=rejections
        )
