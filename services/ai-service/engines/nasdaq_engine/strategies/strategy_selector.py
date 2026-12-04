"""
Strategy Selector & Orchestrator.
Selects and evaluates the most appropriate strategy for the active market regime,
session context, and higher-timeframe condition.
"""

from typing import List, Optional
from ..schemas import (
    CandidateSetup, MarketRegime, SessionContext, FairValueGap,
    OrderBlock, LiquidityPool, Candle, TreasuryYieldsState, VolumeProfileState,
    MTFConflictState
)
from .trend_continuation import TrendContinuationStrategy
from .reversal import InstitutionalReversalStrategy
from .breakout import OpeningRangeBreakoutStrategy
from .swing import InstitutionalSwingStrategy

class StrategySelector:
    def __init__(self):
        self.trend_strat = TrendContinuationStrategy()
        self.reversal_strat = InstitutionalReversalStrategy()
        self.orb_strat = OpeningRangeBreakoutStrategy()
        self.swing_strat = InstitutionalSwingStrategy()

    def select_and_evaluate(
        self,
        regime: MarketRegime,
        session: SessionContext,
        current_price: float,
        atr_15m: float,
        atr_4h: float,
        rvol: float,
        htf_bias: str,
        trend_1w: str,
        trend_1d: str,
        ranked_fvgs_15m: List[FairValueGap],
        order_blocks_15m: List[OrderBlock],
        obs_4h: List[OrderBlock],
        fvgs_4h: List[FairValueGap],
        liquidity_pools: List[LiquidityPool],
        candles_5m: List[Candle],
        yields: TreasuryYieldsState,
        volume_profile: Optional[VolumeProfileState] = None,
        mtf_conflict: Optional[MTFConflictState] = None
    ) -> List[CandidateSetup]:
        candidates: List[CandidateSetup] = []
        if mtf_conflict and mtf_conflict.classification == "INSUFFICIENT_DATA":
            return candidates

        effective_bias = (
            mtf_conflict.dominant_bias
            if (mtf_conflict and mtf_conflict.dominant_bias in ("BULLISH", "BEARISH"))
            else htf_bias
        )

        # 1. ORB Breakout Strategy (Active during NY Opening Range window)
        if session.is_rth_open and session.orb_established:
            orb_setup = self.orb_strat.evaluate(session, current_price, candles_5m, atr_15m, rvol)
            if orb_setup:
                candidates.append(orb_setup)

        # 2. Institutional Reversal Strategy (Active on external SWEEP_RECLAIM)
        swept_pool = next((p for p in liquidity_pools if p.interaction_type == "SWEEP_RECLAIM"), None)
        if swept_pool:
            opposing_pool = next((p for p in liquidity_pools if p.id != swept_pool.id), None)
            best_fvg = ranked_fvgs_15m[0] if ranked_fvgs_15m else None
            rev_setup = self.reversal_strat.evaluate(current_price, atr_15m, swept_pool, best_fvg, opposing_pool)
            if rev_setup:
                candidates.append(rev_setup)

        # 3. Trend Continuation Strategy (Active in Trending / Volatility Expansion / Countertrend Pullback)
        if regime.condition in ("TRENDING", "VOLATILITY_EXPANSION") or (
            mtf_conflict and mtf_conflict.classification in ("ALIGNED", "COUNTERTREND_PULLBACK")
        ):
            cont_setup = self.trend_strat.evaluate(
                effective_bias, current_price, atr_15m, ranked_fvgs_15m, order_blocks_15m, liquidity_pools, volume_profile
            )
            if cont_setup:
                candidates.append(cont_setup)

        # 4. Institutional Swing Strategy (Multi-Day Alignment)
        if trend_1w == trend_1d and trend_1w in ("BULLISH", "BEARISH"):
            swing_setup = self.swing_strat.evaluate(
                trend_1w, trend_1d, current_price, atr_4h, obs_4h, fvgs_4h, liquidity_pools, yields
            )
            if swing_setup:
                candidates.append(swing_setup)

        # Filter candidates strictly by MTF conflict permitted directions
        if mtf_conflict and mtf_conflict.permitted_directions:
            candidates = [c for c in candidates if c.direction in mtf_conflict.permitted_directions]

        return candidates
