"""
Module 7: Institutional Order Flow & Auction Theory Engine.
Analyzes 15M & 1H Cumulative Volume Delta (CVD), Volume Imbalance Ratio,
1M ATR + RVOL Passive Absorption, and Failed Auction Detection.
"""

from typing import List, Optional
from ..schemas import Candle, OrderFlowState
from .indicators import TechnicalIndicatorsEngine


class OrderFlowEngine:
    @staticmethod
    def compute_bar_delta(c: Candle) -> float:
        """
        Approximates Bar Delta using Close Location Value (CLV) and real volume.
        """
        price_range = max(c.high - c.low, 0.01)
        clv = ((c.close - c.low) - (c.high - c.close)) / price_range
        return round(c.volume * clv, 2)

    @classmethod
    def analyze_order_flow(
        cls,
        candles_15m: List[Candle],
        candles_1m: List[Candle],
        atr_15m: float,
        candles_1h: Optional[List[Candle]] = None
    ) -> OrderFlowState:
        if not candles_15m:
            return OrderFlowState()

        # 1. Compute 15M & 1H Cumulative Delta and Volume Imbalance Ratio
        deltas_15m = [cls.compute_bar_delta(c) for c in candles_15m[-20:]]
        cum_delta_15m = sum(deltas_15m)

        pos_vol = sum(d for d in deltas_15m if d > 0)
        neg_vol = abs(sum(d for d in deltas_15m if d < 0))
        vol_imbalance = round(pos_vol / max(neg_vol, 1.0), 2) if (pos_vol > 0 or neg_vol > 0) else 1.0

        cum_delta_1h = 0.0
        if candles_1h:
            cum_delta_1h = sum(cls.compute_bar_delta(c) for c in candles_1h[-20:])

        # 2. Detect Genuine Passive Absorption on 1M using real 1M ATR + 1M RVOL >= 1.5x
        absorption = False
        absorption_level = None
        absorption_side = "NONE"

        if len(candles_1m) >= 20:
            atr_1m = TechnicalIndicatorsEngine.calc_atr(candles_1m, period=14)
            vols_1m = [b.volume for b in candles_1m[-25:-5] if b.volume > 0]
            avg_vol_1m = (sum(vols_1m) / len(vols_1m)) if vols_1m else 0.0

            if atr_1m > 0 and avg_vol_1m > 0:
                for bar in candles_1m[-5:]:
                    body = abs(bar.close - bar.open)
                    bar_rvol = bar.volume / avg_vol_1m
                    if bar_rvol >= 1.5 and body < (0.45 * atr_1m):
                        upper_wick = bar.high - max(bar.open, bar.close)
                        lower_wick = min(bar.open, bar.close) - bar.low
                        if lower_wick > max(body * 2.0, atr_1m * 0.45):
                            absorption = True
                            absorption_level = round(bar.low, 2)
                            absorption_side = "BID"
                        elif upper_wick > max(body * 2.0, atr_1m * 0.45):
                            absorption = True
                            absorption_level = round(bar.high, 2)
                            absorption_side = "ASK"

        # 3. Failed Auction Detection on 15M (pierce 20-bar extreme + reject back inside with RVOL >= 1.2)
        failed_auction = False
        failed_auction_level = None
        if len(candles_15m) >= 22:
            prior_20 = candles_15m[-21:-1]
            prior_high = max(b.high for b in prior_20)
            prior_low = min(b.low for b in prior_20)
            last_bar = candles_15m[-1]
            prior_vols = [b.volume for b in prior_20 if b.volume > 0]
            avg_v15 = (sum(prior_vols) / len(prior_vols)) if prior_vols else 0.0
            last_rvol = (last_bar.volume / avg_v15) if avg_v15 > 0 else 1.0

            if last_bar.high > prior_high and last_bar.close < prior_high and last_rvol >= 1.2:
                failed_auction = True
                failed_auction_level = round(prior_high, 2)
            elif last_bar.low < prior_low and last_bar.close > prior_low and last_rvol >= 1.2:
                failed_auction = True
                failed_auction_level = round(prior_low, 2)

        # 4. CVD Divergence (scaled dynamically to ATR instead of fixed 20.0 pts)
        delta_div = "NONE"
        if len(candles_15m) >= 10:
            price_trend = candles_15m[-1].close - candles_15m[-10].close
            move_thresh = max(atr_15m * 0.8, 15.0)
            if price_trend < -move_thresh and cum_delta_15m > 0:
                delta_div = "BULLISH_ABSORPTION"
            elif price_trend > move_thresh and cum_delta_15m < 0:
                delta_div = "BEARISH_ABSORPTION"
            elif (price_trend > move_thresh and cum_delta_15m > 0) or (price_trend < -move_thresh and cum_delta_15m < 0):
                delta_div = "CONCORDANT"

        return OrderFlowState(
            cumulative_delta_15m=round(cum_delta_15m, 2),
            cumulative_delta_1h=round(cum_delta_1h, 2),
            delta_divergence=delta_div,
            absorption_detected=absorption,
            absorption_level=absorption_level,
            absorption_side=absorption_side,
            failed_auction_detected=failed_auction,
            failed_auction_level=failed_auction_level,
            volume_imbalance_ratio=vol_imbalance
        )
