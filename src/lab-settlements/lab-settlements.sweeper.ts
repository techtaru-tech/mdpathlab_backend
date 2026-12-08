import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { LabSettlementsService } from './lab-settlements.service.js';

export const LAB_SETTLEMENT_SWEEPER_ID = 'lab-settlement-sweeper';
const RUN_EVERY_MS = 60_000;

/**
 * Every minute, after the fact (nothing in the booking or report code knows about it): writes one ORDER row per lab
 * booking whose report is ready, and reverses it if the booking is later cancelled or fully refunded. Idempotent
 * (one of each per booking, enforced by the database).
 */
@Injectable()
export class LabSettlementsSweeper implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('LabSettlements');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settlements: LabSettlementsService,
  ) {}

  onModuleInit() {
    const tick = () => void this.runOnce().catch((err) => this.logger.error(`Lab settlement run failed: ${(err as Error).message}`));
    setTimeout(tick, 50_000).unref();
    this.timer = setInterval(tick, RUN_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(): Promise<{ recorded: number; reversed: number; skipped?: boolean }> {
    if (this.running) return { recorded: 0, reversed: 0, skipped: true };
    this.running = true;
    const startedAt = new Date();
    try {
      const reversed = await this.settlements.reverseCancelled();
      const recorded = await this.settlements.recordEarnings();
      await this.heartbeat({ lastRunAt: startedAt, lastSuccessAt: startedAt, lastProcessed: recorded + reversed, lastError: null });
      if (recorded || reversed) this.logger.log(`Lab settlements: ${recorded} booking(s), ${reversed} reversal(s)`);
      return { recorded, reversed };
    } catch (err) {
      await this.heartbeat({ lastRunAt: startedAt, lastError: (err as Error).message.slice(0, 500) }).catch(() => undefined);
      throw err;
    } finally {
      this.running = false;
    }
  }

  private heartbeat(data: { lastRunAt: Date; lastSuccessAt?: Date; lastProcessed?: number; lastError: string | null }) {
    return this.prisma.referralJobHeartbeat.upsert({ where: { id: LAB_SETTLEMENT_SWEEPER_ID }, create: { id: LAB_SETTLEMENT_SWEEPER_ID, ...data }, update: data });
  }
}
