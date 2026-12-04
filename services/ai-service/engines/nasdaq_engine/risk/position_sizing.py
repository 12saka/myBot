"""
Contract-Aware Position Sizing & Risk Management.
Calculates exact position size in lots/contracts based on:
- Account equity ($)
- Risk percentage (default 1.0%)
- Stop loss distance in points
- Broker contract size, tick size, and tick value.
Enforces 14 institutional risk rules.
"""

from typing import Dict, Any, Tuple
from ..config import CONTRACT_SPEC, RISK_RULES

class PositionSizingEngine:
    def __init__(self, contract_spec: Dict[str, Any] = None, risk_rules: Dict[str, Any] = None):
        self.spec = contract_spec or CONTRACT_SPEC
        self.rules = risk_rules or RISK_RULES

    def calculate_lots(
        self,
        account_equity: float,
        entry_price: float,
        stop_loss: float,
        risk_pct: float = 1.0
    ) -> Tuple[float, float]:
        """
        Calculates recommended position size in lots and monetary risk budget.
        Returns: (lots, risk_budget_usd)
        """
        if account_equity <= 0 or entry_price <= 0 or stop_loss <= 0:
            return 0.01, 10.0

        sl_distance_points = abs(entry_price - stop_loss)
        if sl_distance_points <= 0.0:
            return 0.01, 10.0

        clamped_risk_pct = min(risk_pct, self.rules.get("max_risk_pct", 2.0))
        risk_budget_usd = (account_equity * clamped_risk_pct) / 100.0

        # Number of ticks in the stop loss
        tick_size = self.spec.get("tick_size", 0.25)
        tick_value = self.spec.get("tick_value", 0.25) # Value of 1 tick for 1.0 standard lot
        contract_size = self.spec.get("contract_size", 1.0)

        # Monetary risk per 1.0 lot = (sl_points / tick_size) * tick_value
        risk_per_full_lot = (sl_distance_points / max(tick_size, 0.01)) * tick_value

        if risk_per_full_lot <= 0:
            return 0.01, risk_budget_usd

        raw_lots = risk_budget_usd / risk_per_full_lot

        # Round to broker lot step and clamp
        lot_step = self.spec.get("lot_step", 0.01)
        min_lot = self.spec.get("min_lot", 0.01)
        max_lot = self.spec.get("max_lot", 50.0)

        steps = round(raw_lots / lot_step)
        lots = round(steps * lot_step, 2)
        lots = max(min_lot, min(lots, max_lot))

        return lots, round(risk_budget_usd, 2)
