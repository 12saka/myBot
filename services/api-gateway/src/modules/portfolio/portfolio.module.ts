import { Module, Controller, Get, Post, Patch, Param, Body, UseGuards, Req, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { IsString, IsNumber, IsPositive, IsEnum, IsOptional } from 'class-validator';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';

enum OrderDirection {
  BUY = 'BUY',
  SELL = 'SELL'
}

enum OrderType {
  MARKET = 'MARKET',
  LIMIT = 'LIMIT'
}

class CreateOrderDto {
  @IsString()
  symbol!: string;

  @IsEnum(OrderDirection)
  direction!: OrderDirection;

  @IsEnum(OrderType)
  type!: OrderType;

  @IsNumber()
  @IsPositive()
  quantity!: number;

  @IsNumber()
  @IsPositive()
  @IsOptional()
  price?: number;

  @IsNumber()
  @IsPositive()
  @IsOptional()
  stopLoss?: number;

  @IsNumber()
  @IsPositive()
  @IsOptional()
  takeProfit?: number;
}

@ApiTags('portfolio')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('portfolio')
export class PortfolioController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Get current user portfolios' })
  async getPortfolio(@Req() req: Request) {
    const userPayload = req.user as any;
    let portfolio = await this.prisma.portfolio.findFirst({
      where: { userId: userPayload.userId },
      include: { assets: true },
    });

    // Create a default portfolio if they don't have one
    if (!portfolio) {
      portfolio = await this.prisma.portfolio.create({
        data: {
          userId: userPayload.userId,
          name: 'Primary Portfolio',
        },
        include: { assets: true },
      });
    }

    return portfolio;
  }

  @Get('positions')
  @ApiOperation({ summary: 'Get all asset positions' })
  async getPositions(@Req() req: Request) {
    const userPayload = req.user as any;
    const portfolio = await this.prisma.portfolio.findFirst({
      where: { userId: userPayload.userId },
    });

    if (!portfolio) {
      return [];
    }

    return this.prisma.asset.findMany({
      where: { portfolioId: portfolio.id },
    });
  }

  @Get('orders')
  @ApiOperation({ summary: 'Get current user order history' })
  async getOrders(@Req() req: Request) {
    const userPayload = req.user as any;
    const portfolio = await this.prisma.portfolio.findFirst({
      where: { userId: userPayload.userId },
    });

    if (!portfolio) {
      return [];
    }

    return this.prisma.order.findMany({
      where: { portfolioId: portfolio.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        trades: {
          take: 1,
          orderBy: { executedAt: 'desc' },
        },
      },
    });
  }

  @Get('performance')
  @ApiOperation({ summary: 'Get historical performance records' })
  async getPerformance(@Req() req: Request) {
    const userPayload = req.user as any;
    const portfolio = await this.prisma.portfolio.findFirst({
      where: { userId: userPayload.userId },
    });

    if (!portfolio) {
      return [];
    }

    let records = await this.prisma.performance.findMany({
      where: { portfolioId: portfolio.id },
      orderBy: { timestamp: 'desc' },
    });

    if (records.length === 0) {
      const wallet = await this.prisma.wallet.findUnique({
        where: { userId: userPayload.userId },
      });
      const currentBal = wallet ? wallet.balance : 0.0;
      return [{
        portfolioId: portfolio.id,
        balance: currentBal,
        profit: 0.0,
        drawdown: 0.0,
        timestamp: new Date()
      }];
    }

    return records;
  }

  @Get('risk')
  @ApiOperation({ summary: 'Get portfolio risk stats' })
  async getRiskMetrics(@Req() req: Request) {
    const userPayload = req.user as any;
    const portfolio = await this.prisma.portfolio.findFirst({
      where: { userId: userPayload.userId },
    });

    if (!portfolio) {
      return { diversificationScore: 100.0, riskScore: 0.0, sharpeRatio: 0.0, maxDrawdown: 0.0 };
    }

    return {
      diversificationScore: portfolio.diversificationScore,
      riskScore: portfolio.riskScore,
      sharpeRatio: portfolio.sharpeRatio,
      maxDrawdown: portfolio.maxDrawdown,
    };
  }

  @Post('order')
  @ApiOperation({ summary: 'Submit a new trading order with risk validation checks' })
  async placeOrder(@Req() req: Request, @Body() dto: CreateOrderDto) {
    const userPayload = req.user as any;
    const rawSymbol = dto.symbol.toUpperCase().trim();
    const isCryptoShort = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP'].includes(rawSymbol);
    const isGoldSym = ['GOLD', 'XAU', 'XAUUSD', 'XAU/USD'].includes(rawSymbol);
    const dbSymbol = isGoldSym ? 'XAU/USD' : isCryptoShort ? `${rawSymbol}/USD` : rawSymbol;
    const symbol = dbSymbol;
    const isLeveragedCfd = isGoldSym || ['EUR/USD', 'GBP/USD', 'USD/JPY', 'US100', 'US30', 'SPX500', 'DAX40', 'OIL'].includes(dbSymbol);
    const leverage = isLeveragedCfd ? 100 : 1;

    // 1. Fetch User details, Wallet, and Risk Profiles
    const user = await this.prisma.user.findUnique({
      where: { id: userPayload.userId },
      include: {
        wallet: true,
        riskProfile: { include: { dailyLossRules: true } },
      },
    });

    if (!user || !user.wallet) {
      throw new BadRequestException('User wallet configuration is missing.');
    }

    // 2. Perform Risk Validation Check (Daily Drawdown rule)
    if (user.riskProfile && user.riskProfile.dailyLossRules.length > 0) {
      const activeRules = user.riskProfile.dailyLossRules.filter(r => r.isTriggered);
      if (activeRules.length > 0) {
        throw new BadRequestException('Order rejected: Daily loss limit rule has been triggered for this account.');
      }
    }

    // 3. Fetch default Portfolio
    let portfolio = await this.prisma.portfolio.findFirst({
      where: { userId: userPayload.userId },
    });

    if (!portfolio) {
      portfolio = await this.prisma.portfolio.create({
        data: { userId: userPayload.userId, name: 'Primary Portfolio' },
      });
    }

    // 4. Fetch execution price from MarketData (LIMIT orders honor planned limit price; MARKET uses live Bid/Ask)
    let market = await this.prisma.marketData.findUnique({ where: { symbol: dbSymbol } });
    if (!market) {
      market = await this.prisma.marketData.findUnique({ where: { symbol: rawSymbol } });
    }

    const executionPrice = dto.type === 'LIMIT'
      ? Number(dto.price || 0)
      : (market
          ? (dto.direction === 'BUY' ? market.askPrice : market.bidPrice)
          : Number(dto.price || 0));

    if (!executionPrice || executionPrice <= 0) {
      throw new BadRequestException(`Live market price unavailable for ${rawSymbol}. Please try again shortly.`);
    }

    const totalCost = parseFloat((dto.quantity * executionPrice).toFixed(2));
    const requiredMargin = parseFloat((totalCost / leverage).toFixed(2));
    const commission = isLeveragedCfd ? 0.0 : parseFloat((totalCost * 0.001).toFixed(2));

    // 5. Margin / Balance Validation (Leveraged CFDs allow both BUY and SELL against 1% required margin)
    if (isLeveragedCfd) {
      if (user.wallet.balance < requiredMargin) {
        throw new BadRequestException(
          `Insufficient margin balance. Required Margin (1:${leverage}): $${requiredMargin.toFixed(2)} USD, Available Balance: $${user.wallet.balance.toFixed(2)} USD.`
        );
      }
    } else if (dto.direction === 'BUY' && user.wallet.balance < totalCost) {
      throw new BadRequestException(`Insufficient wallet balance. Cost: $${totalCost.toFixed(2)} USD, Balance: $${user.wallet.balance.toFixed(2)} USD.`);
    }

    // 6. Execute Order cleanly in a single Transaction (LIMIT stays PENDING; MARKET fills immediately)
    return this.prisma.$transaction(async (tx) => {
      const isPendingLimit = dto.type === 'LIMIT';

      const order = await tx.order.create({
        data: {
          portfolioId: portfolio.id,
          symbol,
          direction: dto.direction,
          type: dto.type,
          quantity: dto.quantity,
          price: executionPrice,
          stopLoss: dto.stopLoss ?? null,
          takeProfit: dto.takeProfit ?? null,
          status: isPendingLimit ? 'PENDING' : 'FILLED',
        },
      });

      if (isPendingLimit) {
        // Pending LIMIT orders do NOT fake-fill or debit cash before price reaches the limit level
        return {
          message: `Pending ${dto.direction} LIMIT order placed @ $${executionPrice.toFixed(2)} (SL: ${order.stopLoss ? `$${order.stopLoss.toFixed(2)}` : 'None'}, TP: ${order.takeProfit ? `$${order.takeProfit.toFixed(2)}` : 'None'}).`,
          orderId: order.id,
          status: 'PENDING',
          direction: dto.direction,
          symbol,
          executionPrice,
          totalCost,
          requiredMargin,
          leverage,
          commission,
          stopLoss: order.stopLoss,
          takeProfit: order.takeProfit,
        };
      }

      // MARKET order execution: record Trade, reserve margin / update balance, and update holdings
      await tx.trade.create({
        data: {
          portfolioId: portfolio.id,
          orderId: order.id,
          symbol,
          direction: dto.direction,
          quantity: dto.quantity,
          executionPrice,
          commission,
        },
      });

      const balanceChange = isLeveragedCfd
        ? -(requiredMargin + commission)
        : (dto.direction === 'BUY' ? -(totalCost + commission) : (totalCost - commission));

      await tx.wallet.update({
        where: { id: user.wallet!.id },
        data: {
          balance: { increment: balanceChange },
        },
      });

      // Update asset holdings in portfolio (CFDs allow both long (+) and short (-) positions)
      const asset = await tx.asset.findFirst({
        where: { portfolioId: portfolio.id, symbol },
      });

      if (isLeveragedCfd) {
        const signedDelta = dto.direction === 'BUY' ? dto.quantity : -dto.quantity;
        if (asset) {
          const newQty = parseFloat((asset.quantity + signedDelta).toFixed(4));
          if (Math.abs(newQty) < 0.0001) {
            await tx.asset.delete({ where: { id: asset.id } });
          } else {
            await tx.asset.update({
              where: { id: asset.id },
              data: { quantity: newQty, averagePrice: executionPrice, currentPrice: executionPrice },
            });
          }
        } else {
          await tx.asset.create({
            data: {
              portfolioId: portfolio.id,
              symbol,
              quantity: signedDelta,
              averagePrice: executionPrice,
              currentPrice: executionPrice,
            },
          });
        }
      } else if (dto.direction === 'BUY') {
        if (asset) {
          const newQty = asset.quantity + dto.quantity;
          const newAvg = ((asset.quantity * asset.averagePrice) + totalCost) / newQty;
          await tx.asset.update({
            where: { id: asset.id },
            data: { quantity: newQty, averagePrice: newAvg, currentPrice: executionPrice },
          });
        } else {
          await tx.asset.create({
            data: {
              portfolioId: portfolio.id,
              symbol,
              quantity: dto.quantity,
              averagePrice: executionPrice,
              currentPrice: executionPrice,
            },
          });
        }
      } else {
        // Spot SELL
        if (!asset || asset.quantity < dto.quantity) {
          throw new BadRequestException(`Insufficient asset quantity. Trying to sell ${dto.quantity} ${symbol}, but holding only ${asset ? asset.quantity : 0}.`);
        }

        const newQty = asset.quantity - dto.quantity;
        if (newQty === 0) {
          await tx.asset.delete({ where: { id: asset.id } });
        } else {
          await tx.asset.update({
            where: { id: asset.id },
            data: { quantity: newQty },
          });
        }
      }

      return {
        message: 'Market order filled successfully.',
        orderId: order.id,
        status: 'FILLED',
        direction: dto.direction,
        symbol,
        executionPrice,
        totalCost,
        requiredMargin,
        leverage,
        commission,
        stopLoss: order.stopLoss,
        takeProfit: order.takeProfit,
      };
    });
  }

  @Patch('order/:id/cancel')
  @ApiOperation({ summary: 'Cancel a pending order owned by the current user' })
  async cancelOrder(@Req() req: Request, @Param('id') id: string) {
    const userPayload = req.user as any;
    const order = await this.prisma.order.findFirst({
      where: {
        id,
        portfolio: {
          userId: userPayload.userId,
        },
      },
    });

    if (!order) {
      throw new BadRequestException('Order not found.');
    }
    if (order.status !== 'PENDING') {
      throw new BadRequestException(`Only pending orders can be cancelled. Current status: ${order.status}.`);
    }

    const cancelled = await this.prisma.order.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    return {
      message: 'Order cancelled successfully.',
      order: cancelled,
    };
  }

  @Get('stats')
  @ApiOperation({ summary: 'Get real computed trading statistics' })
  async getStats(@Req() req: any) {
    const userId = req.user?.sub || req.user?.id;

    // Total trades count
    const totalTrades = await this.prisma.order.count({
      where: userId ? { portfolio: { userId } } : {},
    });

    // Fetch performance records to calculate win rate and volatility
    const perfRecords = await this.prisma.performance.findMany({
      where: userId ? { portfolio: { userId } } : {},
      orderBy: { timestamp: 'desc' },
      take: 30,
    });

    const dailyReturns: number[] = [];
    let positiveDays = 0;
    for (let i = 0; i < perfRecords.length - 1; i++) {
      const prev = perfRecords[i + 1].balance;
      const curr = perfRecords[i].balance;
      const diff = curr - prev;
      if (diff > 0) {
        positiveDays++;
      }
      if (prev > 0) {
        dailyReturns.push(diff / prev);
      }
    }
    const winRate = perfRecords.length > 1
      ? ((positiveDays / (perfRecords.length - 1)) * 100).toFixed(1)
      : '0.0';

    // Signals followed (orders that were placed or executed)
    const signalsFollowed = await this.prisma.order.count({
      where: {
        ...(userId ? { portfolio: { userId } } : {}),
        status: { in: ['FILLED', 'PENDING'] },
      },
    });

    // AI accuracy: strictly computed from genuinely filled, closed signals with verified outcomes (zero fake defaults)
    const recentSignals = await this.prisma.signal.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    let verifiedWins = 0;
    let verifiedDecisiveCount = 0;
    for (const sig of recentSignals) {
      const r = (sig.aiReasoning as any) || {};
      const status = r.lifecycleState || r.status || '';
      const outcome = r.outcome || '';
      const isFilled = Boolean(r.isOrderFilled === true || (r.filledPrice && Number(r.filledPrice) > 0));
      const isClosed = status === 'CLOSED' || ['TP1_HIT', 'TP2_HIT', 'SL_HIT', 'BREAKEVEN'].includes(outcome);
      if (!isFilled || !isClosed) continue;

      if (typeof r.pnlR === 'number') {
        if (r.pnlR > 0) {
          verifiedWins++;
          verifiedDecisiveCount++;
        } else if (r.pnlR < 0) {
          verifiedDecisiveCount++;
        }
      } else if (outcome === 'TP1_HIT' || outcome === 'TP2_HIT') {
        verifiedWins++;
        verifiedDecisiveCount++;
      } else if (outcome === 'SL_HIT') {
        verifiedDecisiveCount++;
      }
    }
    const aiAccuracy = verifiedDecisiveCount > 0
      ? ((verifiedWins / verifiedDecisiveCount) * 100).toFixed(1)
      : '0.0';

    // Average AI confidence from recent signals
    const recentActiveSignals = recentSignals.slice(0, 20);
    const avgConfidence = recentActiveSignals.length > 0
      ? (recentActiveSignals.reduce((sum, s) => sum + s.winProbability, 0) / recentActiveSignals.length).toFixed(0)
      : '0';

    // Annualized Volatility calculation (0.0 when insufficient real return history — no dummy 12.5%)
    const meanReturn = dailyReturns.length > 0 ? dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length : 0;
    const variance = dailyReturns.length > 0 ? dailyReturns.reduce((a, b) => a + Math.pow(b - meanReturn, 2), 0) / dailyReturns.length : 0;
    const portfolioVolatility = dailyReturns.length > 1 ? Math.sqrt(variance) * Math.sqrt(252) * 100 : 0.0;

    return {
      totalTrades,
      winRate: `${winRate}%`,
      signalsFollowed,
      aiAccuracy: `${aiAccuracy}%`,
      avgConfidence: `${avgConfidence}%`,
      portfolioVolatility: portfolioVolatility.toFixed(1),
      totalSignalsGenerated: recentSignals.length,
    };
  }

  @Get('broker')
  @ApiOperation({ summary: 'Get connected broker account details and statistics' })
  async getBrokerDetails(@Req() req: Request) {
    const userPayload = req.user as any;
    const profile = await this.prisma.profile.findUnique({
      where: { userId: userPayload.userId }
    });

    if (!profile || !profile.brokerType || profile.brokerType === 'None') {
      const statsData = await this.getStats(req);
      return {
        connected: false,
        broker: 'None',
        accountId: 'N/A',
        balance: 0,
        equity: 0,
        totalTrades: statsData.totalTrades,
        winRate: statsData.winRate,
        signalsFollowed: statsData.signalsFollowed,
        aiAccuracy: statsData.aiAccuracy,
      };
    }

    if (profile.brokerType.toLowerCase() === 'alpaca') {
      const alpacaKey = profile.brokerKey || process.env.ALPACA_KEY;
      const alpacaSecret = profile.brokerSecret || process.env.ALPACA_SECRET;

      if (!alpacaKey || !alpacaSecret) {
        const statsData = await this.getStats(req);
        return {
          connected: false,
          broker: 'Alpaca',
          accountId: 'N/A',
          balance: 0,
          equity: 0,
          totalTrades: statsData.totalTrades,
          winRate: statsData.winRate,
          signalsFollowed: statsData.signalsFollowed,
          aiAccuracy: statsData.aiAccuracy,
        };
      }

      try {
        // Try paper trading API first
        let response = await fetch('https://paper-api.alpaca.markets/v2/account', {
          headers: {
            'APCA-API-KEY-ID': alpacaKey,
            'APCA-API-SECRET-KEY': alpacaSecret,
          },
        });

        if (!response.ok) {
          // Try live trading API fallback
          response = await fetch('https://api.alpaca.markets/v2/account', {
            headers: {
              'APCA-API-KEY-ID': alpacaKey,
              'APCA-API-SECRET-KEY': alpacaSecret,
            },
          });
        }

        if (!response.ok) {
          throw new Error(`Alpaca API error: ${response.statusText}`);
        }

        const accountData = await response.json();
        const statsData = await this.getStats(req);
        return {
          connected: true,
          broker: 'Alpaca',
          accountId: accountData.account_number || accountData.id || 'N/A',
          balance: parseFloat(accountData.cash || '0'),
          equity: parseFloat(accountData.portfolio_value || accountData.equity || '0'),
          totalTrades: statsData.totalTrades,
          winRate: statsData.winRate,
          signalsFollowed: statsData.signalsFollowed,
          aiAccuracy: statsData.aiAccuracy,
        };
      } catch (err: any) {
        console.warn(`[BrokerService] Failed to fetch real Alpaca data: ${err.message}. Using DB stats.`);
      }
    }

    if (profile.brokerType.toLowerCase() === 'mt5') {
      const statsData = await this.getStats(req);
      const brokerProfile = await (this.prisma as any).userBrokerProfile.findUnique({
        where: { userId: userPayload.userId },
      });

      if (!brokerProfile || brokerProfile.status !== 'connected') {
        return {
          connected: false,
          broker: 'MetaTrader 5',
          accountId: profile.brokerKey || 'N/A',
          balance: 0,
          equity: 0,
          totalTrades: statsData.totalTrades,
          winRate: statsData.winRate,
          signalsFollowed: statsData.signalsFollowed,
          aiAccuracy: statsData.aiAccuracy,
          message: 'MT5 broker is not connected.',
        };
      }

      return {
        connected: true,
        broker: 'MetaTrader 5',
        accountId: brokerProfile.accountLogin,
        server: brokerProfile.server,
        balance: brokerProfile.balance,
        equity: brokerProfile.equity,
        margin: brokerProfile.margin,
        freeMargin: brokerProfile.freeMargin,
        currency: brokerProfile.currency,
        leverage: brokerProfile.leverage,
        lastSyncedAt: brokerProfile.lastSyncedAt,
        totalTrades: statsData.totalTrades,
        winRate: statsData.winRate,
        signalsFollowed: statsData.signalsFollowed,
        aiAccuracy: statsData.aiAccuracy,
      };
    }

    // Default/fallback
    const statsData = await this.getStats(req);
    return {
      connected: false,
      broker: profile.brokerType,
      accountId: profile.brokerKey || 'N/A',
      balance: 0,
      equity: 0,
      totalTrades: statsData.totalTrades,
      winRate: statsData.winRate,
      signalsFollowed: statsData.signalsFollowed,
      aiAccuracy: statsData.aiAccuracy,
    };
  }
}

@Module({ controllers: [PortfolioController] })
export class PortfolioModule {}
