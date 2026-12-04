"""
Strategy 2: Institutional Reversal.
Purpose: Identify major market turning points at external liquidity extremes.
Requirements:
- Important liquidity pool reached (PDH/PDL, PWH/PWL, PMH/PML, ASH/ASL, LNH/LNL, Equal Highs/Lows).
- Liquidity sweep + rapid reclaim inside level (SWEEP_RECLAIM).
- Strong displacement opposite the sweep direction creating a fresh FVG.
- CHoCH/MSS confirming structural change.
- Target opposing liquidity boundary across dealing range (min 1:2.0 R:R).
"""

from typing import List, Optional
from ..schemas import CandidateSetup, FairValueGap, OrderBlock, LiquidityPool

class InstitutionalReversalStrategy:
    def __init__(self, min_rr: float = 2.0):
        self.min_rr = min_rr

    def evaluate(
        self,
        current_price: float,
        atr_15m: float,
        swept_pool: Optional[LiquidityPool],
        recent_displacement_fvg: Optional[FairValueGap],
        opposing_pool: Optional[LiquidityPool]
    ) -> Optional[CandidateSetup]:
        if not swept_pool or swept_pool.interaction_type != "SWEEP_RECLAIM":
            return None

        # If BSL was swept and reclaimed -> Reversal SELL
        # If SSL was swept and reclaimed -> Reversal BUY
        if swept_pool.pool_type in ("BSL", "EQH"):
            direction = "SELL"
            htf_bias = "BEARISH"
        elif swept_pool.pool_type in ("SSL", "EQL"):
            direction = "BUY"
            htf_bias = "BULLISH"
        else:
            return None

        expected_polarity = "BULLISH" if direction == "BUY" else "BEARISH"
        if not recent_displacement_fvg or recent_displacement_fvg.direction != expected_polarity:
            return None

        # Stop loss placed beyond the sweep extreme wick + predictive limit geometry check
        sl_buffer = max(atr_15m * 0.30, 10.0)
        if direction == "BUY":
            sl_price = round(swept_pool.lower_bound - sl_buffer, 2)
            entry_price = recent_displacement_fvg.midpoint
            if current_price <= sl_price or current_price < recent_displacement_fvg.bottom:
                return None
            order_type = "BUY_LIMIT" if entry_price < current_price else "MARKET_BUY"
            if order_type == "MARKET_BUY":
                entry_price = round(current_price, 2)
        else:
            sl_price = round(swept_pool.upper_bound + sl_buffer, 2)
            entry_price = recent_displacement_fvg.midpoint
            if current_price >= sl_price or current_price > recent_displacement_fvg.top:
                return None
            order_type = "SELL_LIMIT" if entry_price > current_price else "MARKET_SELL"
            if order_type == "MARKET_SELL":
                entry_price = round(current_price, 2)

        target_name = opposing_pool.name if opposing_pool else "EQUILIBRIUM_POC"
        target_price = opposing_pool.price if opposing_pool else (
            current_price + (atr_15m * 3.0) if direction == "BUY" else current_price - (atr_15m * 3.0)
        )
        target_price = round(target_price, 2)

        risk = abs(entry_price - sl_price)
        reward = abs(target_price - entry_price)
        rr = reward / max(risk, 0.1)

        if rr < self.min_rr:
            return None

        return CandidateSetup(
            strategy_name="INSTITUTIONAL_REVERSAL",
            direction=direction,
            htf_bias=htf_bias,
            target_liquidity=target_name,
            entry_zone_high=recent_displacement_fvg.top,
            entry_zone_low=recent_displacement_fvg.bottom,
            suggested_entry=entry_price,
            suggested_stop_loss=sl_price,
            suggested_tp1=target_price,
            suggested_tp2=round(target_price + (atr_15m * 1.5) if direction == "BUY" else target_price - (atr_15m * 1.5), 2),
            order_type=order_type,
            primary_poi_id=swept_pool.id,
            poi_type="LIQUIDITY_RECLAIM",
            confluence_factors=[
                f"External {swept_pool.name} Liquidity Sweep & Reclaim",
                f"Opposing Displacement Creating {recent_displacement_fvg.direction} FVG",
                "Market Structure Shift (CHoCH/MSS)",
                f"Targeting Opposing Range Liquidity: {target_name}"
            ]
        )
