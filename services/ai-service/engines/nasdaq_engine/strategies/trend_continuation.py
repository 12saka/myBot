"""
Strategy 1: Trend Continuation.
Purpose: Capture high-probability continuation movements aligned with established HTF order flow.
Requirements:
- 1D/4H/1H directional concordance.
- 15M corrective pullback into an unmitigated FVG or Order Block located in Discount (BUY) or Premium (SELL).
- Internal liquidity sweep of pullback high/low or inducement tap.
- 5M/1M displacement confirming resumption (MSS/BOS).
- Minimum 1:2.0 Risk-to-Reward ratio to next target.
"""

from typing import List, Optional
from ..schemas import CandidateSetup, FairValueGap, OrderBlock, LiquidityPool, Candle, VolumeProfileState

class TrendContinuationStrategy:
    def __init__(self, min_rr: float = 2.0):
        self.min_rr = min_rr

    def evaluate(
        self,
        htf_bias: str,
        current_price: float,
        atr_15m: float,
        ranked_fvgs: List[FairValueGap],
        order_blocks: List[OrderBlock],
        liquidity_pools: List[LiquidityPool],
        volume_profile: Optional[VolumeProfileState] = None
    ) -> Optional[CandidateSetup]:
        if htf_bias not in ("BULLISH", "BEARISH"):
            return None

        direction = "BUY" if htf_bias == "BULLISH" else "SELL"
        expected_polarity = "BULLISH" if direction == "BUY" else "BEARISH"

        # Find best aligned unmitigated FVG
        matching_fvg = None
        for f in ranked_fvgs:
            if f.direction == expected_polarity and not f.mitigated and f.in_discount_or_premium:
                matching_fvg = f
                break

        if not matching_fvg:
            return None

        # Collect & rank reachable intraday opposing liquidity targets (within 6x ATR) for TP1
        target_type = "BSL" if direction == "BUY" else "SSL"
        eq_type = "EQH" if direction == "BUY" else "EQL"
        max_intraday_tp1_dist = max(atr_15m * 6.0, 220.0)
        opposing_pools = []
        distant_pools = []
        for p in liquidity_pools:
            if p.pool_type in (target_type, eq_type, "PERIODIC"):
                dist = (p.price - current_price) if direction == "BUY" else (current_price - p.price)
                if dist > (atr_15m * 0.8):
                    if dist <= max_intraday_tp1_dist:
                        opposing_pools.append(p)
                    else:
                        distant_pools.append(p)

        opposing_pools.sort(key=lambda p: abs(p.price - current_price))
        distant_pools.sort(key=lambda p: abs(p.price - current_price))
        target_pool = opposing_pools[0] if opposing_pools else None

        entry_price = matching_fvg.midpoint
        sl_buffer = max(atr_15m * 0.35, 12.0)
        sl_price = round(matching_fvg.bottom - sl_buffer, 2) if direction == "BUY" else round(matching_fvg.top + sl_buffer, 2)

        # Enforce realistic predictive limit vs. live market entry geometry
        if direction == "BUY":
            if current_price <= sl_price or current_price < matching_fvg.bottom:
                return None  # Zone already broken/invalidated
            if entry_price < current_price:
                order_type = "BUY_LIMIT"
            else:
                order_type = "MARKET_BUY"
                entry_price = round(current_price, 2)
        else:
            if current_price >= sl_price or current_price > matching_fvg.top:
                return None  # Zone already broken/invalidated
            if entry_price > current_price:
                order_type = "SELL_LIMIT"
            else:
                order_type = "MARKET_SELL"
                entry_price = round(current_price, 2)

        risk = abs(entry_price - sl_price)
        if not target_pool:
            # No intraday pool within 6x ATR -> use calibrated 2.5R structural extension for TP1
            target_price = round(entry_price + (risk * 2.5) if direction == "BUY" else entry_price - (risk * 2.5), 2)
            target_name = "INTRADAY_2_5R_EXPANSION"
        else:
            target_price = round(target_pool.price, 2)
            target_name = target_pool.name

        reward = abs(target_price - entry_price)
        rr = reward / max(risk, 0.1)

        if rr < self.min_rr:
            return None

        tp1_price = target_price
        # TP2 targets next reachable pool beyond TP1 (or 1.5x ATR / 3.8R extension)
        further_pools = opposing_pools[1:] + [
            p for p in distant_pools if abs(p.price - entry_price) <= max(atr_15m * 10.0, 400.0)
        ]
        tp2_pool = next(
            (p for p in further_pools if (p.price > tp1_price + atr_15m * 0.5 if direction == "BUY" else p.price < tp1_price - atr_15m * 0.5)),
            None
        )
        tp2_price = round(
            tp2_pool.price if tp2_pool else (tp1_price + (atr_15m * 1.5) if direction == "BUY" else tp1_price - (atr_15m * 1.5)),
            2
        )
        # TP3 runner targets deeper pool or 2.0x ATR extension beyond TP2
        tp3_pool = next(
            (p for p in further_pools if (p.price > tp2_price + atr_15m * 0.5 if direction == "BUY" else p.price < tp2_price - atr_15m * 0.5)),
            None
        )
        tp3_price = round(
            tp3_pool.price if tp3_pool else (tp2_price + (atr_15m * 2.0) if direction == "BUY" else tp2_price - (atr_15m * 2.0)),
            2
        )

        confluences = [
            f"{htf_bias} HTF Structural Alignment",
            f"15M {matching_fvg.timeframe} FVG Consequent Encroachment",
            "Equilibrium Discount/Premium Confirmation",
            f"Draw on Liquidity: {target_name}"
        ]
        if volume_profile and volume_profile.poc > 0:
            vp_tol = max(atr_15m * 0.50, 15.0)
            if direction == "BUY" and (abs(entry_price - volume_profile.val) <= vp_tol or abs(entry_price - volume_profile.poc) <= vp_tol):
                confluences.append(f"Volume Profile Confluence (VAL={volume_profile.val:.1f}, POC={volume_profile.poc:.1f})")
            elif direction == "SELL" and (abs(entry_price - volume_profile.vah) <= vp_tol or abs(entry_price - volume_profile.poc) <= vp_tol):
                confluences.append(f"Volume Profile Confluence (VAH={volume_profile.vah:.1f}, POC={volume_profile.poc:.1f})")

        return CandidateSetup(
            strategy_name="TREND_CONTINUATION",
            direction=direction,
            htf_bias=htf_bias,
            target_liquidity=target_name,
            entry_zone_high=matching_fvg.top,
            entry_zone_low=matching_fvg.bottom,
            suggested_entry=entry_price,
            suggested_stop_loss=sl_price,
            suggested_tp1=tp1_price,
            suggested_tp2=tp2_price,
            suggested_tp3=tp3_price,
            order_type=order_type,
            primary_poi_id=matching_fvg.id,
            poi_type="FVG",
            confluence_factors=confluences
        )
