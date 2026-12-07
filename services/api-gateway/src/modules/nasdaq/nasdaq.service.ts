import { Injectable, Logger, BadGatewayException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { NasdaqEngineOverviewData } from '@trademind/shared';
import { replaySignalLifecycle, LifecycleBar, LifecycleInput } from '../signals/signal-lifecycle.engine';

@Injectable()
export class NasdaqService {
  private readonly logger = new Logger(NasdaqService.name);
  private readonly aiServiceUrl: string;
  private lastEmittedAlertKey = '';
  private replayBusy = false;
  private static readonly TERMINAL_STATES = ['CLOSED', 'TP2_HIT', 'SL_HIT', 'CANCELLED', 'EXPIRED', 'INVALIDATED'];

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsGateway: NotificationsGateway
  ) {
    let rawUrl = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').trim().replace(/\/+$/, '');
    if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
      rawUrl = (rawUrl.includes('localhost') || rawUrl.includes('127.0.0.1') || rawUrl.includes(':8000'))
        ? `http://${rawUrl}`
        : `https://${rawUrl}`;
    }
    this.aiServiceUrl = rawUrl;
  }

  private async fetchAiService(path: string, timeoutMs = 45_000): Promise<Response> {
    const url = `${this.aiServiceUrl}${path}`;
    const apiKey = process.env.AI_SERVICE_API_KEY || 'internal-secret-key';
    let lastErr: any = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'X-AI-API-Key': apiKey
          },
          signal: AbortSignal.timeout(timeoutMs)
        });
        if ((res.status === 502 || res.status === 503) && attempt < 2) {
          this.logger.warn(`[NASDAQ] AI-Service returned ${res.status} (Render cold start?). Retrying in 3s...`);
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        return res;
      } catch (err: any) {
        lastErr = err;
        if (attempt < 2) {
          this.logger.warn(`[NASDAQ] AI-Service fetch attempt ${attempt} failed (${err?.cause?.message || err.message}). Retrying in 3s...`);
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    }
    const detail = lastErr?.cause?.message || lastErr?.message || 'Unknown network error';
    throw new Error(`${detail} (url=${url})`);
  }

  private static readonly MAX_DAILY_US100_SIGNALS = 4;

  async getOverview(accountEquity?: number, riskPct?: number, forceRefresh = false): Promise<NasdaqEngineOverviewData> {
    try {
      const params = new URLSearchParams();
      if (accountEquity && Number.isFinite(accountEquity) && accountEquity > 0) {
        params.set('account_equity', String(accountEquity));
      }
      if (riskPct && Number.isFinite(riskPct) && riskPct > 0) {
        params.set('risk_pct', String(riskPct));
      }
      if (forceRefresh) {
        params.set('force_refresh', 'true');
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      const response = await this.fetchAiService(`/engines/nasdaq/overview${qs}`);

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        let detail = errBody;
        try {
          const parsed = JSON.parse(errBody);
          if (parsed?.detail) {
            detail = typeof parsed.detail === 'string' ? parsed.detail : JSON.stringify(parsed.detail);
          }
        } catch {}
        throw new Error(`AI-Service returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 240)}` : ''}`);
      }

      const data = await response.json();

      // Handle active signal lifecycle: cancel/expire or persist new approved signal
      if (data.active_signal && data.active_signal.direction !== 'WAIT') {
        const status = data.active_signal.lifecycle_status || 'ACTIVE';
        if (status === 'CANCELLED' || status === 'EXPIRED') {
          await this.expireActiveSignal(data.active_signal);
        } else {
          await this.syncActiveSignal(data.active_signal);
        }
      }

      // Broadcast high-priority real-time NASDAQ news alerts via WebSocket (deduplicated)
      if (Array.isArray(data.news_alerts) && data.news_alerts.length > 0) {
        const alertKey = data.news_alerts.map((a: any) => `${a.severity}:${a.event_title}`).join('|');
        if (alertKey !== this.lastEmittedAlertKey) {
          this.lastEmittedAlertKey = alertKey;
          this.notificationsGateway.server?.emit('nasdaq:news_alert', {
            symbol: 'US100',
            is_news_blackout: Boolean(data.is_news_blackout),
            calendar_feed_status: data.calendar_feed_status || 'LIVE',
            alerts: data.news_alerts,
            timestamp_utc: data.timestamp_utc
          });
          this.logger.warn(`[NASDAQ-NEWS] Broadcasted ${data.news_alerts.length} news alert(s): ${alertKey}`);
        }
      }

      return data as NasdaqEngineOverviewData;
    } catch (err: any) {
      this.logger.error(`Failed to fetch live overview from Python NASDAQ Engine (${this.aiServiceUrl}): ${err.message}`);
      throw new BadGatewayException(`NASDAQ Engine Error: ${err.message}`);
    }
  }

  private async isDailyCircuitBreakerTripped(): Promise<boolean> {
    const startOfUtcDay = new Date();
    startOfUtcDay.setUTCHours(0, 0, 0, 0);
    const todaysCount = await this.prisma.signal.count({
      where: {
        symbol: 'US100',
        createdAt: { gte: startOfUtcDay }
      }
    });
    if (todaysCount >= NasdaqService.MAX_DAILY_US100_SIGNALS) {
      this.logger.warn(
        `[NASDAQ-RISK-BREAKER] Daily signal cap reached (${todaysCount}/${NasdaqService.MAX_DAILY_US100_SIGNALS}). Blocking new US100 publications.`
      );
      return true;
    }
    return false;
  }

  private async expireActiveSignal(signal: any) {
    try {
      const now = new Date();
      await this.prisma.signal.updateMany({
        where: {
          symbol: 'US100',
          expiresAt: { gt: now }
        },
        data: {
          expiresAt: now
        }
      });
      this.notificationsGateway.server?.emit('nasdaq:signal_expired', {
        symbol: 'US100',
        signal_id: signal.id,
        status: signal.lifecycle_status,
        reason: signal.lifecycle_reason || 'Entry expired or invalidated',
        published_at_utc: signal.published_at_utc || signal.created_at_utc,
        expired_at_utc: now.toISOString()
      });
      this.logger.warn(`[NASDAQ-ENGINE] Signal ${signal.id} ${signal.lifecycle_status}: ${signal.lifecycle_reason}`);
    } catch (err: any) {
      this.logger.warn(`Failed to expire active NASDAQ signal in database: ${err.message}`);
    }
  }

  private async syncActiveSignal(signal: any) {
    try {
      if (await this.isDailyCircuitBreakerTripped()) {
        return;
      }

      const existing = await this.prisma.signal.findFirst({
        where: {
          symbol: 'US100',
          expiresAt: { gt: new Date() }
        }
      });

      if (!existing) {
        const publishedAtUtc = signal.published_at_utc || signal.created_at_utc || new Date().toISOString();
        const strategySlug = `nasdaq-${String(signal.strategy || 'trend-continuation').toLowerCase().replace(/_/g, '-')}`;
        const created = await this.prisma.signal.create({
          data: {
            strategyKey: strategySlug,
            symbol: 'US100',
            direction: signal.direction,
            entryPrice: signal.entry_price,
            stopLoss: signal.stop_loss,
            takeProfit1: signal.take_profit_1,
            takeProfit2: signal.take_profit_2,
            riskRewardRatio: signal.risk_reward_tp1 || 2.0,
            winProbability: signal.composite_score || 85.0,
            durationEstimate: 'Intraday Session',
            aiReasoning: {
              status: 'WAITING_FOR_ENTRY',
              orderType: signal.order_type,
              grade: signal.signal_grade,
              confluences: signal.confluence_reasons,
              invalidationLevel: signal.invalidation_level,
              invalidationCondition: signal.invalidation_condition,
              takeProfit3: signal.take_profit_3 ?? null,
              publishedAtUtc,
              publishedAtEt: signal.published_at_et || '',
              publishedAtEat: signal.published_at_eat || ''
            },
            expiresAt: new Date(signal.expires_at_utc || (Date.now() + 4 * 3600_000))
          }
        });

        this.notificationsGateway.server?.emit('signal:created', {
          ...created,
          published_at_utc: publishedAtUtc,
          published_at_et: signal.published_at_et || '',
          published_at_eat: signal.published_at_eat || ''
        });
        this.logger.log(
          `[NASDAQ-ENGINE] Persisted & published ${signal.direction} signal ${created.id} at ${signal.entry_price} (Published: ${signal.published_at_et || publishedAtUtc})`
        );
      }
    } catch (err: any) {
      this.logger.warn(`Failed to sync active NASDAQ signal to database: ${err.message}`);
    }
  }

  async getAccuracyAudit(forceRefresh = false): Promise<any> {
    try {
      const qs = forceRefresh ? '?force_refresh=true' : '';
      const response = await this.fetchAiService(`/engines/nasdaq/accuracy-audit${qs}`, 60_000);
      if (!response.ok) {
        throw new Error(`AI-Service accuracy-audit returned HTTP ${response.status}`);
      }
      return await response.json();
    } catch (err: any) {
      this.logger.error(`Failed to fetch NASDAQ accuracy audit: ${err.message}`);
      throw new BadGatewayException(`NASDAQ Accuracy Audit Error: ${err.message}`);
    }
  }

  /**
   * Live 60-Second Deterministic Bar-Replay Lifecycle Tracker for US100 signals.
   * Replays completed real NQ=F 5M bars against open/pending US100 signals so every
   * published signal records genuine bar-verified Entry Hit time, TP1/TP2, SL, MAE, MFE, and Realized R.
   */
  @Interval(60_000)
  async handleNasdaqPositionManagement() {
    if (this.replayBusy) return;
    this.replayBusy = true;
    try {
      const now = new Date();
      const candidates = await this.prisma.signal.findMany({
        where: {
          symbol: 'US100',
          direction: { in: ['BUY', 'SELL'] },
          createdAt: { gte: new Date(now.getTime() - 14 * 24 * 3600_000) }
        },
        orderBy: { createdAt: 'asc' },
        take: 100
      });

      const openSignals = candidates.filter((s) => {
        const r = (s.aiReasoning as any) || {};
        const st = r.lifecycleState || r.status || 'WAITING_FOR_ENTRY';
        if (NasdaqService.TERMINAL_STATES.includes(st) || r.closedAt) return false;
        return true;
      });
      if (openSignals.length === 0) return;

      const resp = await this.fetchAiService('/engines/nasdaq/replay-bars?resolution=5m', 20_000);
      if (!resp.ok) return;
      const payload = await resp.json();
      const bars: LifecycleBar[] = Array.isArray(payload?.bars) ? payload.bars : [];
      const barMs: number = Number(payload?.barMs) || 300_000;
      const spread: number = Number(payload?.spread) || 0.75;
      if (bars.length === 0) return;

      for (const sig of openSignals) {
        try {
          const r = (sig.aiReasoning as any) || {};
          const createdMs = new Date(sig.createdAt).getTime();
          const isPartial = r.lifecycleState === 'PARTIALLY_FILLED' || r.status === 'TP1_HIT';
          const isFilled = Boolean(r.isOrderFilled || isPartial || r.lifecycleState === 'POSITION_OPEN' || (r.filledPrice && Number(r.filledPrice) > 0));
          const initialSl = Number(r.initialStopLoss ?? sig.stopLoss);
          const lastProcessed = r.lifecycleProcessedUntil
            ? new Date(r.lifecycleProcessedUntil).getTime()
            : Math.ceil(createdMs / barMs) * barMs;

          const input: LifecycleInput = {
            direction: sig.direction as 'BUY' | 'SELL',
            orderType: r.orderType || (sig.direction === 'BUY' ? 'BUY_LIMIT' : 'SELL_LIMIT'),
            entryPrice: Number(sig.entryPrice),
            initialStopLoss: initialSl,
            currentStopLoss: Number(sig.stopLoss),
            tp1: Number(sig.takeProfit1),
            tp2: Number(sig.takeProfit2 || sig.takeProfit1),
            state: isPartial ? 'PARTIALLY_FILLED' : isFilled ? 'POSITION_OPEN' : 'WAITING_FOR_ENTRY',
            filledPrice: isFilled ? Number(r.filledPrice || sig.entryPrice) : null,
            filledAt: isFilled ? new Date(r.filledAt || sig.createdAt).getTime() : null,
            bankedR: typeof r.bankedR === 'number' ? r.bankedR : 0,
            remainingFraction: isPartial ? 0.5 : 1,
            orderExpiresAt: sig.expiresAt ? new Date(sig.expiresAt).getTime() : createdMs + 4 * 3600_000,
            maxHoldMs: 24 * 3600_000,
            spread,
            processFromTime: bars[0].time > lastProcessed ? bars[0].time : lastProcessed,
            barMs,
            runningMfeR: typeof r.mfeR === 'number' ? r.mfeR : 0,
            runningMaeR: typeof r.maeR === 'number' ? r.maeR : 0
          };

          const result = replaySignalLifecycle(input, bars);
          if (result.events.length === 0 && result.nextProcessFromTime === input.processFromTime) {
            continue;
          }

          const lastEv = result.events[result.events.length - 1];
          const nextReasoning: any = {
            ...r,
            initialStopLoss: initialSl,
            lifecycleProcessedUntil: new Date(result.nextProcessFromTime).toISOString(),
            lastValidatedAt: now.toISOString(),
            bankedR: result.bankedR,
            mfeR: result.mfeR,
            maeR: result.maeR,
            holdingDurationMinutes: result.holdingDurationMinutes,
            zoneHeld: result.zoneHeld
          };

          if (result.filledPrice) {
            nextReasoning.isOrderFilled = true;
            nextReasoning.filledPrice = result.filledPrice;
            nextReasoning.filledAt = new Date(result.filledAt!).toISOString();
          }

          const updateData: any = {};
          if (result.closed) {
            nextReasoning.status = result.outcome === 'UNFILLED' || result.outcome === 'CANCELLED' ? 'EXPIRED' : 'CLOSED';
            nextReasoning.lifecycleState = nextReasoning.status;
            nextReasoning.outcome = result.outcome;
            nextReasoning.closeReason = result.closeReason;
            nextReasoning.closedAt = lastEv ? new Date(lastEv.time).toISOString() : now.toISOString();
            nextReasoning.exitPrice = result.exitPrice;
            nextReasoning.pnlR = result.realizedR;
          } else if (result.state === 'PARTIALLY_FILLED') {
            nextReasoning.status = 'PARTIALLY_FILLED';
            nextReasoning.lifecycleState = 'PARTIALLY_FILLED';
            nextReasoning.outcome = 'TP1_HIT';
            updateData.stopLoss = result.currentStopLoss;
          } else if (result.state === 'POSITION_OPEN') {
            nextReasoning.status = 'POSITION_OPEN';
            nextReasoning.lifecycleState = 'POSITION_OPEN';
            if (result.currentStopLoss > 0 && result.currentStopLoss !== Number(sig.stopLoss)) {
              updateData.stopLoss = result.currentStopLoss;
            }
          }

          updateData.aiReasoning = nextReasoning;
          const updated = await this.prisma.signal.update({ where: { id: sig.id }, data: updateData });
          this.notificationsGateway.server?.emit('signal:updated', updated);
        } catch (sigErr: any) {
          this.logger.warn(`[NASDAQ-REPLAY] Signal ${sig.id} replay notice: ${sigErr.message}`);
        }
      }
    } catch (err: any) {
      this.logger.warn(`[NASDAQ-REPLAY] Cycle notice: ${err.message}`);
    } finally {
      this.replayBusy = false;
    }
  }
}
