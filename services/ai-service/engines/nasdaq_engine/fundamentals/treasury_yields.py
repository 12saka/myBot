"""
Module 9 & 11: NASDAQ Macro, Yields, VIX, Sector & Mega-Cap Intelligence.
Monitors US Treasury yields (2Y, 10Y, 30Y), yield curve (2s10s, 2s30s), Real Yields,
Credit Spreads, FedWatch, VIX volatility expansion, and Mega-Cap constituent impulse.
"""

from typing import Dict, Any, List
from ..schemas import TreasuryYieldsState, MacroContextState
from ..config import MEGA_CAP_CONSTITUENTS, MACRO_TICKERS

class MacroIntelligenceEngine:
    def evaluate_yields(
        self,
        us10y_yield: float,
        us02y_yield: float = 4.25,
        us30y_yield: float = 4.60,
        us10y_change_1h: float = 0.0
    ) -> TreasuryYieldsState:
        curve_2s10s = round((us10y_yield - us02y_yield) * 100.0, 1)  # Basis points
        curve_2s30s = round((us30y_yield - us02y_yield) * 100.0, 1)
        real_yield = round(us10y_yield - 2.25, 2)  # Proxy (10Y minus 2.25% breakeven)

        # Classify tech duration headwind vs tailwind
        momentum = "NEUTRAL"
        tech_pressure = "NEUTRAL"
        if us10y_change_1h > 0.05:
            momentum = "SURGING"
            tech_pressure = "HEAVY_HEADWIND"
        elif us10y_change_1h > 0.02:
            momentum = "RISING"
            tech_pressure = "MILD_HEADWIND"
        elif us10y_change_1h < -0.05:
            momentum = "COLLAPSING"
            tech_pressure = "STRONG_TAILWIND"
        elif us10y_change_1h < -0.02:
            momentum = "FALLING"
            tech_pressure = "STRONG_TAILWIND"

        return TreasuryYieldsState(
            us02y=round(us02y_yield, 2),
            us10y=round(us10y_yield, 2),
            us30y=round(us30y_yield, 2),
            us10y_change_1h=round(us10y_change_1h, 3),
            curve_2s10s_bps=curve_2s10s,
            curve_2s30s_bps=curve_2s30s,
            real_yield_proxy=real_yield,
            yield_momentum=momentum,
            tech_duration_pressure=tech_pressure
        )

    def evaluate_macro_and_sector(
        self,
        vix: float = 16.5,
        vix_change_pct: float = 0.0,
        dxy: float = 104.2,
        dxy_change_1h: float = 0.0,
        mega_cap_changes: Dict[str, float] = None,
        sox_change_pct: float = 0.0,
        spx_change_pct: float = 0.0,
        rut_change_pct: float = 0.0
    ) -> MacroContextState:
        # Compute Weighted Mega-Cap Impulse Score (-100 to +100)
        stock_changes = mega_cap_changes or {}
        weighted_score = 0.0
        total_weight = 0.0

        for ticker, meta in MEGA_CAP_CONSTITUENTS.items():
            w = meta["weight"]
            chg = stock_changes.get(ticker, 0.0)
            weighted_score += (chg * w * 25.0)  # Scale to index impulse
            total_weight += w

        impulse = round(max(-100.0, min(100.0, weighted_score)), 1)
        vix_spike = vix > 22.0 or vix_change_pct > 8.0

        sentiment = "NEUTRAL"
        if vix < 18.0 and impulse > 10.0 and sox_change_pct >= 0:
            sentiment = "RISK_ON"
        elif vix > 20.0 or impulse < -15.0 or vix_spike:
            sentiment = "RISK_OFF"

        return MacroContextState(
            vix=round(vix, 2),
            vix_change_pct=round(vix_change_pct, 2),
            vix_spike_alert=vix_spike,
            dxy=round(dxy, 2),
            dxy_change_1h=round(dxy_change_1h, 2),
            spx_change_pct=round(spx_change_pct, 2),
            rut_change_pct=round(rut_change_pct, 2),
            sox_change_pct=round(sox_change_pct, 2),
            mega_cap_weighted_impulse=impulse,
            risk_sentiment=sentiment,
            rolling_correlation_us10y_us100_20=0.0,
            rolling_correlation_vix_us100_20=0.0
        )
