import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NasdaqService } from './nasdaq.service';
import { NasdaqEngineOverviewData } from '@trademind/shared';

@ApiTags('NASDAQ (US100) Quantitative Engine')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/nasdaq')
export class NasdaqController {
  constructor(private readonly nasdaqService: NasdaqService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get institutional multi-timeframe overview and active signals for NASDAQ (US100)' })
  @ApiQuery({ name: 'accountEquity', required: false, type: Number })
  @ApiQuery({ name: 'riskPct', required: false, type: Number })
  @ApiQuery({ name: 'forceRefresh', required: false, type: Boolean })
  async getOverview(
    @Query('accountEquity') accountEquity?: string,
    @Query('riskPct') riskPct?: string,
    @Query('forceRefresh') forceRefresh?: string,
  ): Promise<NasdaqEngineOverviewData> {
    const equity = accountEquity ? Number(accountEquity) : undefined;
    const risk = riskPct ? Number(riskPct) : undefined;
    const refresh = forceRefresh === 'true';
    return this.nasdaqService.getOverview(equity, risk, refresh);
  }

  @Get('accuracy-audit')
  @ApiOperation({ summary: 'Get 10-area institutional signal accuracy, walk-forward, and confidence calibration audit for NASDAQ (US100)' })
  @ApiQuery({ name: 'forceRefresh', required: false, type: Boolean })
  async getAccuracyAudit(@Query('forceRefresh') forceRefresh?: string): Promise<any> {
    return this.nasdaqService.getAccuracyAudit(forceRefresh === 'true');
  }
}
