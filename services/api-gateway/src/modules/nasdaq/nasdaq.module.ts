import { Module } from '@nestjs/common';
import { NasdaqController } from './nasdaq.controller';
import { NasdaqService } from './nasdaq.service';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SubscriptionModule } from '../subscription/subscription.module';

@Module({
  imports: [PrismaModule, NotificationsModule, SubscriptionModule],
  controllers: [NasdaqController],
  providers: [NasdaqService],
  exports: [NasdaqService],
})
export class NasdaqModule {}
