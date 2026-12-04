import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { PhleboCommissionService } from './phlebo-commission.service.js';

export const PHLEBO_COMMISSION_SWEEPER_ID = 'phlebo-commission-sweeper';
const RUN_EVERY_MS = 60_000;

/**
 * Every minute, after the fact (nothing in the add-on, report or cancellation code knows about it):
 * 1. fixes the phlebotomist's rate on each newly confirmed add-on,
 * 2. writes one earning per add-on once the booking's report is ready (withdrawable after the hold period),
 * 3. reverses an earned add-on whose booking was cancelled or fully refunded.
 * Each step is idempotent (one earning and one reversal per add-on, enforced by the database).
 */
@Injectable()
export class PhleboCommissionSweeper implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('PhleboCommission');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly commission: PhleboCommissionService,
  ) {}

  onModuleInit() {
    const tick = () => void this.runOnce().catch((err) => this.logger.error(`Phlebo commission run failed: ${(err as Error).message}`));
    setTimeout(tick, 40_000).unref();
    this.timer = setInterval(tick, RUN_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(): Promise<{ rates: number; earned: number; reversed: number; skipped?: boolean }> {
    if (this.running) return { rates: 0, earned: 0, reversed: 0, skipped: true };
    this.running = true;
    const startedAt = new Date();
    try {
      const reversed = await this.commission.reverseCancelled();
      const rates = await this.commission.recordRates();
      const earned = await this.commission.recordEarnings();
      await this.heartbeat({ lastRunAt: startedAt, lastSuccessAt: startedAt, lastProcessed: earned + reversed, lastError: null });
      if (earned || reversed) this.logger.log(`Phlebo commission: ${earned} earning(s), ${reversed} reversal(s)`);
      return { rates, earned, reversed };
    } catch (err) {
      await this.heartbeat({ lastRunAt: startedAt, lastError: (err as Error).message.slice(0, 500) }).catch(() => undefined);
      throw err;
    } finally {
      this.running = false;
    }
  }

  private heartbeat(data: { lastRunAt: Date; lastSuccessAt?: Date; lastProcessed?: number; lastError: string | null }) {
    return this.prisma.referralJobHeartbeat.upsert({ where: { id: PHLEBO_COMMISSION_SWEEPER_ID }, create: { id: PHLEBO_COMMISSION_SWEEPER_ID, ...data }, update: data });
  }
}
