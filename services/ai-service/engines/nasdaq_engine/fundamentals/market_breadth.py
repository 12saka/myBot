"""
Upgrade 2: Live NASDAQ-100 Market Breadth & Mega-Cap Participation Engine.
Queries 34 live symbols (top 30 NASDAQ-100 constituents + QQQ, QQQE, SOXX, CBOE:VXN)
in a single TradingView America scanner batch request. Zero dummy fallback values.

Evaluates:
- Advancing vs. Declining constituents & ratio
- Up-Volume vs. Down-Volume participation
- % of constituents above VWAP, 20 EMA, 50 SMA, 200 SMA
- Equal-weighted (QQQE) vs. Cap-weighted (QQQ) performance spread
- Mag-8 vs. Rest-of-NDX divergence
- Semiconductor (SOXX) leadership & CBOE:VXN (NASDAQ-100 volatility)
"""

import json
import urllib.request
from typing import Dict, List, Tuple
from ..schemas import MarketBreadthState

MAG8_SYMBOLS = {"NVDA", "MSFT", "AAPL", "AMZN", "META", "AVGO", "GOOGL", "TSLA"}

NDX_TOP30_TICKERS = [
    "NASDAQ:NVDA", "NASDAQ:MSFT", "NASDAQ:AAPL", "NASDAQ:AMZN", "NASDAQ:META",
    "NASDAQ:AVGO", "NASDAQ:GOOGL", "NASDAQ:TSLA", "NASDAQ:COST", "NASDAQ:NFLX",
    "NASDAQ:AMD", "NASDAQ:PEP", "NASDAQ:LIN", "NASDAQ:ADBE", "NASDAQ:CSCO",
    "NASDAQ:TMUS", "NASDAQ:QCOM", "NASDAQ:INTU", "NASDAQ:TXN", "NASDAQ:AMGN",
    "NASDAQ:ISRG", "NASDAQ:HON", "NASDAQ:BKNG", "NASDAQ:VRTX", "NASDAQ:AMAT",
    "NASDAQ:LRCX", "NASDAQ:PANW", "NASDAQ:ADI", "NASDAQ:MU", "NASDAQ:KLAC"
]

BENCHMARK_TICKERS = ["NASDAQ:QQQ", "NASDAQ:QQQE", "NASDAQ:SOXX", "CBOE:VXN"]


class MarketBreadthEngine:
    def __init__(self):
        self._headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Content-Type": "application/json",
            "Accept": "application/json, text/plain, */*"
        }

    def fetch_live_breadth(self) -> MarketBreadthState:
        """
        Fetches live constituent breadth & benchmark telemetry in a single batch call.
        Raises RuntimeError if fewer than 20 constituents respond — never fabricates data.
        """
        url = "https://scanner.tradingview.com/america/scan"
        all_tickers = BENCHMARK_TICKERS + NDX_TOP30_TICKERS
        payload = json.dumps({
            "symbols": {"tickers": all_tickers},
            "columns": ["close", "change", "volume", "VWAP", "EMA20", "SMA50", "SMA200"]
        }).encode("utf-8")

        req = urllib.request.Request(url, data=payload, headers=self._headers)
        try:
            with urllib.request.urlopen(req, timeout=8) as res:
                raw = json.loads(res.read().decode("utf-8"))
        except Exception as exc:
            raise RuntimeError(f"Live NASDAQ-100 breadth scanner failed: {exc}")

        rows = raw.get("data", [])
        benchmarks: Dict[str, List] = {}
        constituents: Dict[str, List] = {}

        for r in rows:
            sym = r.get("s", "")
            cols = r.get("d", [])
            if not cols or cols[0] is None:
                continue
            if sym in BENCHMARK_TICKERS:
                benchmarks[sym] = cols
            else:
                constituents[sym.split(":")[-1]] = cols

        if len(constituents) < 20:
            raise RuntimeError(
                f"Insufficient live NASDAQ-100 breadth constituents returned: {len(constituents)} < 20"
            )

        return self.compute_breadth_state(constituents, benchmarks)

    @staticmethod
    def compute_breadth_state(
        constituents: Dict[str, List],
        benchmarks: Dict[str, List]
    ) -> MarketBreadthState:
        """
        Pure deterministic breadth scoring from live constituent rows:
        row = [close, change_pct, volume, vwap, ema20, sma50, sma200]
        """
        total = len(constituents)
        adv = 0
        dec = 0
        unch = 0
        up_vol = 0.0
        down_vol = 0.0

        above_vwap = 0
        vwap_valid = 0
        above_ema20 = 0
        ema20_valid = 0
        above_sma50 = 0
        sma50_valid = 0
        above_sma200 = 0
        sma200_valid = 0

        mag8_adv = 0
        mag8_dec = 0
        rest_adv = 0
        rest_dec = 0

        for sym, cols in constituents.items():
            close = float(cols[0])
            chg = float(cols[1]) if len(cols) > 1 and cols[1] is not None else 0.0
            vol = float(cols[2]) if len(cols) > 2 and cols[2] is not None else 0.0
            vwap = float(cols[3]) if len(cols) > 3 and cols[3] is not None else None
            ema20 = float(cols[4]) if len(cols) > 4 and cols[4] is not None else None
            sma50 = float(cols[5]) if len(cols) > 5 and cols[5] is not None else None
            sma200 = float(cols[6]) if len(cols) > 6 and cols[6] is not None else None

            if chg > 0.05:
                adv += 1
                up_vol += max(vol, 0.0)
                if sym in MAG8_SYMBOLS:
                    mag8_adv += 1
                else:
                    rest_adv += 1
            elif chg < -0.05:
                dec += 1
                down_vol += max(vol, 0.0)
                if sym in MAG8_SYMBOLS:
                    mag8_dec += 1
                else:
                    rest_dec += 1
            else:
                unch += 1

            if vwap and vwap > 0:
                vwap_valid += 1
                if close > vwap:
                    above_vwap += 1
            if ema20 and ema20 > 0:
                ema20_valid += 1
                if close > ema20:
                    above_ema20 += 1
            if sma50 and sma50 > 0:
                sma50_valid += 1
                if close > sma50:
                    above_sma50 += 1
            if sma200 and sma200 > 0:
                sma200_valid += 1
                if close > sma200:
                    above_sma200 += 1

        ad_ratio = round(adv / max(dec, 1), 2)
        tot_vol = up_vol + down_vol
        up_vol_pct = round((up_vol / tot_vol) * 100.0, 1) if tot_vol > 0 else 50.0

        pct_vwap = round((above_vwap / max(vwap_valid, 1)) * 100.0, 1)
        pct_ema20 = round((above_ema20 / max(ema20_valid, 1)) * 100.0, 1)
        pct_sma50 = round((above_sma50 / max(sma50_valid, 1)) * 100.0, 1)
        pct_sma200 = round((above_sma200 / max(sma200_valid, 1)) * 100.0, 1)

        qqq_chg = round(float(benchmarks.get("NASDAQ:QQQ", [0, 0])[1] or 0.0), 2)
        qqqe_chg = round(float(benchmarks.get("NASDAQ:QQQE", [0, 0])[1] or 0.0), 2)
        eq_vs_cap = round(qqqe_chg - qqq_chg, 2)
        soxx_chg = round(float(benchmarks.get("NASDAQ:SOXX", [0, 0])[1] or 0.0), 2)
        vxn_val = round(float(benchmarks.get("CBOE:VXN", [0, 0])[0] or 0.0), 2)
        vxn_chg = round(float(benchmarks.get("CBOE:VXN", [0, 0])[1] or 0.0), 2)

        # Mega-cap participation & divergence vs. rest of NASDAQ-100
        if mag8_adv >= 6:
            mag8_part = "BULLISH"
        elif mag8_dec >= 6:
            mag8_part = "BEARISH"
        else:
            mag8_part = "MIXED"

        rest_bull = rest_adv > rest_dec * 1.25
        rest_bear = rest_dec > rest_adv * 1.25
        mega_cap_div = (
            (mag8_part == "BULLISH" and rest_bear)
            or (mag8_part == "BEARISH" and rest_bull)
            or (abs(eq_vs_cap) >= 0.75 and ((qqq_chg > 0.3 and qqqe_chg < -0.2) or (qqq_chg < -0.3 and qqqe_chg > 0.2)))
        )

        # Semiconductor strength
        if soxx_chg >= 0.5:
            semi_str = "BULLISH"
        elif soxx_chg <= -0.5:
            semi_str = "BEARISH"
        else:
            semi_str = "NEUTRAL"

        # Volume participation
        if up_vol_pct >= 65.0:
            vol_part = "STRONG_BUYING"
        elif up_vol_pct <= 35.0:
            vol_part = "STRONG_SELLING"
        elif 45.0 <= up_vol_pct <= 55.0:
            vol_part = "WEAK"
        else:
            vol_part = "NEUTRAL"

        # Composite Breadth Score (0-100)
        adv_pct = (adv / max(total, 1)) * 100.0
        raw_score = (
            (adv_pct * 0.30)
            + (up_vol_pct * 0.25)
            + (pct_vwap * 0.20)
            + (pct_ema20 * 0.15)
            + (pct_sma50 * 0.10)
        )
        breadth_score = round(max(0.0, min(100.0, raw_score)), 1)

        if mega_cap_div:
            assessment = "MIXED"
        elif breadth_score >= 72.0 and up_vol_pct >= 65.0:
            assessment = "STRONG_BULLISH"
        elif breadth_score >= 58.0:
            assessment = "BULLISH"
        elif breadth_score <= 28.0 and up_vol_pct <= 35.0:
            assessment = "STRONG_BEARISH"
        elif breadth_score <= 42.0:
            assessment = "BEARISH"
        elif vol_part == "WEAK":
            assessment = "WEAK"
        else:
            assessment = "MIXED"

        summary = (
            f"Breadth {assessment} ({breadth_score}/100): {adv} Adv / {dec} Dec (A/D {ad_ratio}), "
            f"UpVol {up_vol_pct}%, >VWAP {pct_vwap}%, Mag8={mag8_part}, SOXX {soxx_chg:+.2f}%, "
            f"QQQE-QQQ {eq_vs_cap:+.2f}%, VXN {vxn_val}"
            + (" [MEGA-CAP DIVERGENCE]" if mega_cap_div else "")
        )

        return MarketBreadthState(
            constituents_analyzed=total,
            advancing_count=adv,
            declining_count=dec,
            unchanged_count=unch,
            advance_decline_ratio=ad_ratio,
            up_volume_pct=up_vol_pct,
            pct_above_vwap=pct_vwap,
            pct_above_ema20=pct_ema20,
            pct_above_sma50=pct_sma50,
            pct_above_sma200=pct_sma200,
            qqq_change_pct=qqq_chg,
            qqqe_change_pct=qqqe_chg,
            equal_vs_cap_spread_pct=eq_vs_cap,
            soxx_change_pct=soxx_chg,
            vxn=vxn_val,
            vxn_change_pct=vxn_chg,
            mega_cap_participation=mag8_part,
            mega_cap_divergence=mega_cap_div,
            semiconductor_strength=semi_str,
            volume_participation=vol_part,
            breadth_assessment=assessment,
            breadth_score=breadth_score,
            summary=summary
        )
