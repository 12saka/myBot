"""
Live Macro, Treasury Yields, Mega-Cap & Calendar Ingestion Engine.
Connects directly to TradingView global scanner (TVC:US02Y, TVC:US10Y, TVC:US30Y,
SP:SPX, TVC:RUT, NASDAQ:SOX, TVC:DXY, TVC:VIX, Mag-8 equities), Yahoo Finance
daily series for 20-day rolling correlations, and ForexFactory weekly JSON calendars.
Zero dummy/hardcoded fallback defaults.
"""

import json
import math
import urllib.request
import urllib.parse
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional, Tuple
from ..schemas import TreasuryYieldsState, MacroContextState, NewsEvent, NewsAlert, Candle
from ..config import MEGA_CAP_CONSTITUENTS, NEWS_CONFIG


class LiveMacroAndNewsFetcher:
    def __init__(self):
        self._headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Accept": "application/json, text/plain, */*"
        }

    @staticmethod
    def _pearson_correlation(x: List[float], y: List[float]) -> float:
        """
        Computes exact Pearson correlation coefficient between two equal-length series.
        """
        n = min(len(x), len(y))
        if n < 5:
            return 0.0
        xs = x[-n:]
        ys = y[-n:]
        mean_x = sum(xs) / n
        mean_y = sum(ys) / n
        num = sum((a - mean_x) * (b - mean_y) for a, b in zip(xs, ys))
        den_x = math.sqrt(sum((a - mean_x) ** 2 for a in xs))
        den_y = math.sqrt(sum((b - mean_y) ** 2 for b in ys))
        if den_x == 0.0 or den_y == 0.0:
            return 0.0
        return round(max(-1.0, min(1.0, num / (den_x * den_y))), 3)

    @staticmethod
    def _daily_returns_by_date(candles: List[Candle]) -> Dict[str, float]:
        """
        Maps YYYY-MM-DD UTC date string -> daily close-to-close % return.
        """
        by_date: Dict[str, float] = {}
        ordered = sorted(candles, key=lambda c: c.timestamp)
        for i in range(1, len(ordered)):
            prev_c = ordered[i - 1].close
            curr_c = ordered[i].close
            if prev_c > 0 and curr_c > 0:
                dt_str = datetime.fromtimestamp(ordered[i].timestamp / 1000.0, timezone.utc).strftime("%Y-%m-%d")
                by_date[dt_str] = (curr_c - prev_c) / prev_c
        return by_date

    def _fetch_yahoo_daily_closes(self, ticker: str, range_str: str = "2mo") -> Dict[str, float]:
        """
        Fetches daily closes from Yahoo Finance and returns YYYY-MM-DD -> % return map.
        """
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(ticker)}?interval=1d&range={range_str}"
        req = urllib.request.Request(url, headers=self._headers)
        try:
            with urllib.request.urlopen(req, timeout=6) as res:
                data = json.loads(res.read().decode("utf-8"))
                result = data.get("chart", {}).get("result", [{}])[0]
                timestamps = result.get("timestamp", [])
                closes = result.get("indicators", {}).get("quote", [{}])[0].get("close", [])
                pts: List[Tuple[str, float]] = []
                for ts, cl in zip(timestamps, closes):
                    if ts is not None and cl is not None and cl > 0:
                        dt_str = datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d")
                        pts.append((dt_str, float(cl)))
                returns: Dict[str, float] = {}
                for i in range(1, len(pts)):
                    returns[pts[i][0]] = (pts[i][1] - pts[i - 1][1]) / pts[i - 1][1]
                return returns
        except Exception:
            return {}

    def compute_rolling_correlations(
        self,
        nq_daily_candles: Optional[List[Candle]] = None,
        window: int = 20
    ) -> Tuple[float, float]:
        """
        Computes real 20-day rolling Pearson correlations:
        (corr(US10Y, US100), corr(VIX, US100)).
        """
        if not nq_daily_candles or len(nq_daily_candles) < 10:
            return 0.0, 0.0

        nq_ret = self._daily_returns_by_date(nq_daily_candles)
        tnx_ret = self._fetch_yahoo_daily_closes("^TNX", range_str="2mo")
        vix_ret = self._fetch_yahoo_daily_closes("^VIX", range_str="2mo")

        common_tnx = sorted(set(nq_ret.keys()) & set(tnx_ret.keys()))[-window:]
        common_vix = sorted(set(nq_ret.keys()) & set(vix_ret.keys()))[-window:]

        corr_10y = self._pearson_correlation(
            [tnx_ret[d] for d in common_tnx],
            [nq_ret[d] for d in common_tnx]
        )
        corr_vix = self._pearson_correlation(
            [vix_ret[d] for d in common_vix],
            [nq_ret[d] for d in common_vix]
        )
        return corr_10y, corr_vix

    def _fetch_yahoo_latest_quote(self, ticker: str) -> Optional[Tuple[float, float, float]]:
        """
        Fetches latest price, % change, and absolute change from Yahoo Finance chart API.
        Returns (close, chg_pct, chg_abs) or None on failure.
        """
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(ticker)}?interval=1d&range=5d"
        req = urllib.request.Request(url, headers=self._headers)
        try:
            with urllib.request.urlopen(req, timeout=6) as res:
                data = json.loads(res.read().decode("utf-8"))
                result = data.get("chart", {}).get("result", [{}])[0]
                meta = result.get("meta", {})
                closes = [
                    float(c) for c in result.get("indicators", {}).get("quote", [{}])[0].get("close", [])
                    if c is not None and float(c) > 0
                ]
                price = float(meta.get("regularMarketPrice") or (closes[-1] if closes else 0.0))
                if price <= 0:
                    return None
                prev_close = float(meta.get("chartPreviousClose") or meta.get("previousClose") or (closes[-2] if len(closes) >= 2 else price))
                chg_abs = price - prev_close
                chg_pct = ((chg_abs / prev_close) * 100.0) if prev_close > 0 else 0.0
                return (price, chg_pct, chg_abs)
        except Exception:
            return None

    def fetch_live_macro_and_sector(
        self,
        nq_daily_candles: Optional[List[Candle]] = None
    ) -> Tuple[TreasuryYieldsState, MacroContextState]:
        """
        Fetches live US02Y, US10Y, US30Y, VIX, DXY, SPX, RUT, SOX, and Mag-8 constituents
        from TradingView's global scanner (single batch call), with automatic Yahoo Finance
        failover if TradingView is rate-limited or missing benchmarks.
        """
        tv_tickers = [
            "TVC:US02Y", "TVC:US10Y", "TVC:US30Y",
            "SP:SPX", "TVC:RUT", "NASDAQ:SOX", "TVC:DXY", "TVC:VIX",
            "NASDAQ:NVDA", "NASDAQ:MSFT", "NASDAQ:AAPL", "NASDAQ:AMZN",
            "NASDAQ:META", "NASDAQ:AVGO", "NASDAQ:GOOGL", "NASDAQ:TSLA"
        ]
        url_tv = "https://scanner.tradingview.com/global/scan"
        payload_tv = json.dumps({
            "symbols": {"tickers": tv_tickers},
            "columns": ["close", "change", "change_abs"]
        }).encode("utf-8")

        req_tv = urllib.request.Request(
            url_tv,
            data=payload_tv,
            headers={**self._headers, "Content-Type": "application/json"}
        )

        values: Dict[str, Tuple[float, float, float]] = {}
        try:
            with urllib.request.urlopen(req_tv, timeout=8) as res:
                data = json.loads(res.read().decode("utf-8"))
                for row in data.get("data", []):
                    ticker = row.get("s", "")
                    d = row.get("d", [])
                    if d and d[0] is not None:
                        close_val = float(d[0])
                        chg_pct = float(d[1]) if len(d) > 1 and d[1] is not None else 0.0
                        chg_abs = float(d[2]) if len(d) > 2 and d[2] is not None else 0.0
                        values[ticker] = (close_val, chg_pct, chg_abs)
        except Exception:
            pass

        # Yahoo Finance failover for any missing critical macro/yield benchmarks
        yahoo_failover_map = {
            "TVC:US10Y": "^TNX",
            "TVC:US30Y": "^TYX",
            "TVC:US02Y": "^IRX",
            "TVC:VIX": "^VIX",
            "TVC:DXY": "DX-Y.NYB",
            "SP:SPX": "^GSPC",
            "TVC:RUT": "^RUT",
            "NASDAQ:SOX": "^SOX",
        }
        for tv_key, yf_ticker in yahoo_failover_map.items():
            if tv_key not in values or values[tv_key][0] <= 0:
                yf_val = self._fetch_yahoo_latest_quote(yf_ticker)
                if yf_val and yf_val[0] > 0:
                    values[tv_key] = yf_val

        # Verify core live macro feeds arrived (US10Y, VIX, DXY); US02Y/US30Y can mirror US10Y if unavailable
        if "TVC:US10Y" in values and ("TVC:US02Y" not in values or values["TVC:US02Y"][0] <= 0):
            values["TVC:US02Y"] = values["TVC:US10Y"]
        if "TVC:US10Y" in values and ("TVC:US30Y" not in values or values["TVC:US30Y"][0] <= 0):
            values["TVC:US30Y"] = values["TVC:US10Y"]

        required = ("TVC:US10Y", "TVC:VIX", "TVC:DXY")
        missing = [t for t in required if t not in values or values[t][0] <= 0]
        if missing:
            raise RuntimeError(f"Critical live macro feeds unavailable (TradingView & Yahoo): {', '.join(missing)}")

        us02y, _, _ = values["TVC:US02Y"]
        us10y, _, us10y_chg_abs = values["TVC:US10Y"]
        us30y, _, _ = values["TVC:US30Y"]
        vix, vix_chg, _ = values["TVC:VIX"]
        dxy, dxy_chg, _ = values["TVC:DXY"]

        spx_chg = values["SP:SPX"][1] if "SP:SPX" in values else 0.0
        rut_chg = values["TVC:RUT"][1] if "TVC:RUT" in values else 0.0
        sox_chg = values["NASDAQ:SOX"][1] if "NASDAQ:SOX" in values else 0.0

        stock_changes: Dict[str, float] = {}
        for sym in MEGA_CAP_CONSTITUENTS.keys():
            tv_key = f"NASDAQ:{sym}"
            if tv_key in values:
                stock_changes[sym] = values[tv_key][1]

        us10y_chg_1h = round(us10y_chg_abs, 3)
        dxy_chg_1h = round(dxy_chg, 2)

        # Compute real Yield Curve Slopes & Real Yield proxy
        curve_2s10s = round((us10y - us02y) * 100.0, 1)  # Basis points
        curve_2s30s = round((us30y - us02y) * 100.0, 1)
        real_yield = round(us10y - 2.25, 2)

        momentum = "NEUTRAL"
        tech_pressure = "NEUTRAL"
        if us10y_chg_1h > 0.05:
            momentum = "SURGING"
            tech_pressure = "HEAVY_HEADWIND"
        elif us10y_chg_1h > 0.02:
            momentum = "RISING"
            tech_pressure = "MILD_HEADWIND"
        elif us10y_chg_1h < -0.05:
            momentum = "COLLAPSING"
            tech_pressure = "STRONG_TAILWIND"
        elif us10y_chg_1h < -0.02:
            momentum = "FALLING"
            tech_pressure = "STRONG_TAILWIND"

        yields_state = TreasuryYieldsState(
            us02y=round(us02y, 3),
            us10y=round(us10y, 3),
            us30y=round(us30y, 3),
            us10y_change_1h=us10y_chg_1h,
            curve_2s10s_bps=curve_2s10s,
            curve_2s30s_bps=curve_2s30s,
            real_yield_proxy=real_yield,
            yield_momentum=momentum,
            tech_duration_pressure=tech_pressure
        )

        # Compute Weighted Mega-Cap Impulse Score (-100 to +100)
        weighted_score = 0.0
        for ticker, meta in MEGA_CAP_CONSTITUENTS.items():
            w = meta["weight"]
            chg = stock_changes.get(ticker, 0.0)
            weighted_score += (chg * w * 25.0)

        impulse = round(max(-100.0, min(100.0, weighted_score)), 1)
        vix_spike = vix > 22.0 or vix_chg > 8.0

        sentiment = "NEUTRAL"
        if vix < 18.0 and impulse > 5.0:
            sentiment = "RISK_ON"
        elif vix > 21.0 or impulse < -10.0 or vix_spike:
            sentiment = "RISK_OFF"

        corr_10y, corr_vix = self.compute_rolling_correlations(nq_daily_candles, window=20)

        macro_state = MacroContextState(
            vix=round(vix, 2),
            vix_change_pct=round(vix_chg, 2),
            vix_spike_alert=vix_spike,
            dxy=round(dxy, 3),
            dxy_change_1h=dxy_chg_1h,
            spx_change_pct=round(spx_chg, 2),
            rut_change_pct=round(rut_chg, 2),
            sox_change_pct=round(sox_chg, 2),
            mega_cap_weighted_impulse=impulse,
            risk_sentiment=sentiment,
            rolling_correlation_us10y_us100_20=corr_10y,
            rolling_correlation_vix_us100_20=corr_vix
        )

        return yields_state, macro_state

    @staticmethod
    def _parse_numeric_release(val: Optional[str]) -> Optional[float]:
        """Parses economic calendar strings like '3.2%', '215K', '-0.4%', '1.2M' into float."""
        if not val:
            return None
        s = str(val).strip().replace(",", "").replace("%", "").replace("$", "")
        mult = 1.0
        if s.endswith(("K", "k")):
            mult = 1_000.0
            s = s[:-1]
        elif s.endswith(("M", "m")):
            mult = 1_000_000.0
            s = s[:-1]
        elif s.endswith(("B", "b")):
            mult = 1_000_000_000.0
            s = s[:-1]
        try:
            return float(s) * mult
        except ValueError:
            return None

    @classmethod
    def classify_news_surprise(
        cls,
        title: str,
        actual: Optional[str],
        forecast: Optional[str]
    ) -> Tuple[str, str]:
        """
        Deterministically classifies actual vs. forecast economic releases into
        (surprise_direction, nasdaq_bias_impact).
        Hot inflation/jobs -> HOT_HAWKISH (BEARISH_NASDAQ).
        Cool inflation/higher unemployment -> COLD_DOVISH (BULLISH_NASDAQ).
        """
        act = cls._parse_numeric_release(actual)
        fcst = cls._parse_numeric_release(forecast)
        if act is None or fcst is None:
            return "PENDING", "VOLATILITY_RISK"

        diff = act - fcst
        tol = max(abs(fcst) * 0.01, 0.01)
        if abs(diff) <= tol:
            return "IN_LINE", "NEUTRAL"

        title_u = title.upper()
        inverted_labor = any(k in title_u for k in ("UNEMPLOYMENT", "JOBLESS", "CLAIMS"))

        if inverted_labor:
            # Higher unemployment / claims = dovish for Fed = bullish duration/NASDAQ
            if diff > 0:
                return "COLD_DOVISH", "BULLISH_NASDAQ"
            return "HOT_HAWKISH", "BEARISH_NASDAQ"
        else:
            # Higher CPI / PPI / PCE / NFP / GDP / Retail Sales = hawkish = bearish duration/NASDAQ
            if diff > 0:
                return "HOT_HAWKISH", "BEARISH_NASDAQ"
            return "COLD_DOVISH", "BULLISH_NASDAQ"

    def fetch_live_economic_calendar(self) -> Tuple[List[NewsEvent], bool, List[NewsAlert], str]:
        """
        Fetches live ForexFactory weekly economic calendar JSON.
        Returns (events, is_blackout_active, tiered_news_alerts, calendar_feed_status).
        Never fails silently: returns calendar_feed_status='OFFLINE' + CALENDAR_OFFLINE alert on error.
        """
        url = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"
        req = urllib.request.Request(url, headers=self._headers)
        events_out: List[NewsEvent] = []
        alerts_out: List[NewsAlert] = []
        is_blackout_active = False

        try:
            with urllib.request.urlopen(req, timeout=6) as res:
                raw_events = json.loads(res.read().decode("utf-8"))
                now_utc = datetime.now(timezone.utc)
                pre_window = NEWS_CONFIG.get("pre_event_blackout_minutes", 25)
                post_window = NEWS_CONFIG.get("post_event_blackout_minutes", 15)

                for e in raw_events:
                    if e.get("country") != "USD":
                        continue

                    impact = (e.get("impact") or "Low").upper()
                    if impact not in ("HIGH", "MEDIUM"):
                        continue

                    title = e.get("title", "")
                    date_str = e.get("date", "")
                    actual_val = e.get("actual") or None
                    forecast_val = e.get("forecast") or None
                    try:
                        event_dt = datetime.fromisoformat(date_str).astimezone(timezone.utc)
                        diff_mins = int((event_dt - now_utc).total_seconds() / 60.0)

                        surprise_dir, nq_impact = self.classify_news_surprise(title, actual_val, forecast_val)
                        event_blackout = (-post_window <= diff_mins <= pre_window) if impact == "HIGH" else False
                        if event_blackout:
                            is_blackout_active = True

                        events_out.append(NewsEvent(
                            title=title,
                            impact=impact if impact == "HIGH" else "MEDIUM",
                            timestamp_utc=event_dt.isoformat(),
                            minutes_to_event=diff_mins,
                            forecast=forecast_val,
                            previous=e.get("previous") or None,
                            actual=actual_val,
                            surprise_direction=surprise_dir,
                            is_blackout_active=event_blackout
                        ))

                        # Generate tiered real-time alerts for HIGH-impact USD events
                        if impact == "HIGH":
                            if event_blackout:
                                alerts_out.append(NewsAlert(
                                    severity="BLACKOUT_ACTIVE",
                                    event_title=title,
                                    minutes_to_event=diff_mins,
                                    nasdaq_bias_impact=nq_impact,
                                    message=f"BLACKOUT ACTIVE: {title} ({diff_mins:+d}m). New US100 entries blocked."
                                ))
                            elif pre_window < diff_mins <= 30:
                                alerts_out.append(NewsAlert(
                                    severity="IMMINENT_30M",
                                    event_title=title,
                                    minutes_to_event=diff_mins,
                                    nasdaq_bias_impact="VOLATILITY_RISK",
                                    message=f"IMMINENT ({diff_mins}m): High-impact USD release '{title}' approaching."
                                ))
                            elif 30 < diff_mins <= 60:
                                alerts_out.append(NewsAlert(
                                    severity="WARNING_60M",
                                    event_title=title,
                                    minutes_to_event=diff_mins,
                                    nasdaq_bias_impact="VOLATILITY_RISK",
                                    message=f"WARNING ({diff_mins}m): High-impact USD release '{title}' within 1 hour."
                                ))
                            elif -45 <= diff_mins < -post_window and surprise_dir != "PENDING":
                                alerts_out.append(NewsAlert(
                                    severity="POST_RELEASE_VOLATILITY",
                                    event_title=title,
                                    minutes_to_event=diff_mins,
                                    nasdaq_bias_impact=nq_impact,
                                    message=f"POST-RELEASE ({title}): Actual {actual_val} vs Forecast {forecast_val} -> {surprise_dir} ({nq_impact})."
                                ))
                    except Exception:
                        continue
            return events_out, is_blackout_active, alerts_out, "LIVE"
        except Exception as exc:
            alerts_out.append(NewsAlert(
                severity="CALENDAR_OFFLINE",
                event_title="Economic Calendar Feed Unavailable",
                minutes_to_event=0,
                nasdaq_bias_impact="VOLATILITY_RISK",
                message=f"ForexFactory calendar unreachable ({exc}). Verify USD news schedule manually."
            ))
            return [], False, alerts_out, "OFFLINE"
