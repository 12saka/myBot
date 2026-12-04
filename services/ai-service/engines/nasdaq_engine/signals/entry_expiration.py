"""
Entry Expiration & Thesis Invalidation Engine.
Monitors pending limit and stop orders to cancel them if:
1. Market structure invalidates the thesis (price closes beyond swing invalidation before fill).
2. Price front-runs target (e.g. reaches >= 85% of distance to TP1 without filling).
3. Tier-1 news blackout window activates.
4. Time expiration threshold is reached.
"""

from typing import Optional, Tuple
from datetime import datetime, timezone
from ..schemas import ExecutableSignal, Candle

class EntryExpirationEngine:
    @staticmethod
    def evaluate_order_status(
        signal: ExecutableSignal,
        current_price: float,
        last_closed_candle: Candle,
        is_news_blackout: bool = False
    ) -> Tuple[str, Optional[str]]:
        """
        Returns (status, reason):
        - ("ACTIVE", None)
        - ("FILLED", "Filled at entry price")
        - ("CANCELLED", "Reason")
        - ("EXPIRED", "Reason")
        """
        now_utc = datetime.now(timezone.utc)

        # 1. Check Time Expiration
        try:
            expires_dt = datetime.fromisoformat(signal.expires_at_utc.replace("Z", "+00:00"))
            if now_utc > expires_dt:
                return "EXPIRED", f"Pending order validity elapsed at {signal.expires_at_utc}"
        except Exception:
            pass

        # 2. Check News Blackout Invalidation
        if is_news_blackout:
            return "CANCELLED", "High-impact news blackout active: pending order cancelled for capital safety"

        # 3. Structural Invalidation Pre-Fill
        if signal.direction == "BUY":
            # If price trades through structural stop loss before entry was touched
            if last_closed_candle.close < signal.invalidation_level:
                return "CANCELLED", f"Structural low violated (${signal.invalidation_level:.2f}) before entry was filled"
        elif signal.direction == "SELL":
            if last_closed_candle.close > signal.invalidation_level:
                return "CANCELLED", f"Structural high violated (${signal.invalidation_level:.2f}) before entry was filled"

        # 4. Target Front-Run / Missed Entry Check
        # If price reaches >= 85% of the distance to TP1 without fill, order is expired as missed
        if signal.direction == "BUY":
            total_target_distance = signal.take_profit_1 - signal.entry_price
            if total_target_distance > 0:
                current_progress = current_price - signal.entry_price
                if current_progress / total_target_distance >= 0.85:
                    return "EXPIRED", f"Price ran 85%+ to TP1 (${signal.take_profit_1:.2f}) without filling limit entry"
        elif signal.direction == "SELL":
            total_target_distance = signal.entry_price - signal.take_profit_1
            if total_target_distance > 0:
                current_progress = signal.entry_price - current_price
                if current_progress / total_target_distance >= 0.85:
                    return "EXPIRED", f"Price ran 85%+ to TP1 (${signal.take_profit_1:.2f}) without filling limit entry"

        # 5. Check Fill Condition
        if signal.direction == "BUY":
            if last_closed_candle.low <= signal.entry_price:
                return "FILLED", f"Buy order filled at ${signal.entry_price:.2f}"
        elif signal.direction == "SELL":
            if last_closed_candle.high >= signal.entry_price:
                return "FILLED", f"Sell order filled at ${signal.entry_price:.2f}"

        return "ACTIVE", None
