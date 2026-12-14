import { BadRequestException } from '@nestjs/common';
import type { OrderStatus } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { WalletService } from '../wallet/wallet.service.js';

/**
 * A booking can be cancelled only before its sample is collected. Once the sample is collected, in the lab or the
 * report is out, the booking is a completed service: cancelling it would tell the patient "booking cancelled" after
 * they got their report, refund wallet money for a test that was done and reverse the lab's and partner's earnings.
 */
export const CANCELLABLE_STATUSES: readonly OrderStatus[] = ['PENDING_PAYMENT', 'CONFIRMED', 'PHLEBOTOMIST_ASSIGNED'];

const STATUS_WORDS: Partial<Record<OrderStatus, string>> = {
  SAMPLE_COLLECTED: 'the sample has already been collected',
  IN_LAB: 'the sample is already in the lab',
  REPORT_READY: 'the report has already been released',
};

export function isCancellable(status: string): boolean {
  return (CANCELLABLE_STATUSES as readonly string[]).includes(status);
}

/** Throws the error every cancel path shows for a booking that is already cancelled or past the point of cancelling. */
export function assertCancellable(status: string): void {
  if (status === 'CANCELLED') throw new BadRequestException('Order is already cancelled');
  if (!isCancellable(status)) {
    const why = STATUS_WORDS[status as OrderStatus] ?? 'it is past the point of cancelling';
    throw new BadRequestException(`This booking can no longer be cancelled — ${why}.`);
  }
}

/**
 * The one way an order is cancelled — used by the patient, admin, lab and home-visit paths so every one of them
 * refunds the wallet the same way. The CANCELLED flip is a conditional update inside the transaction, so when several
 * cancel requests arrive at once exactly one of them wins and only that one credits the wallet. The same condition
 * refuses a booking whose sample was collected in the meantime (see CANCELLABLE_STATUSES).
 *
 * Returns changed:false when the order was already cancelled (or does not exist); the caller decides the error.
 * Throws BadRequestException when the booking is past the point of cancelling.
 * Money paid online is not refunded here — that is a manual refund from the Razorpay dashboard.
 */
export async function cancelOrderOnce(
  prisma: PrismaService,
  wallet: WalletService,
  opts: { orderId: string; note: string; changedBy: string },
): Promise<{ changed: boolean; walletRefunded: number; phlebotomistId: string | null }> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.order.updateMany({
      where: { id: opts.orderId, status: { in: [...CANCELLABLE_STATUSES] } },
      data: { status: 'CANCELLED' },
    });
    if (claimed.count !== 1) {
      const current = await tx.order.findUnique({ where: { id: opts.orderId }, select: { status: true } });
      if (current && current.status !== 'CANCELLED') assertCancellable(current.status);
      return { changed: false, walletRefunded: 0, phlebotomistId: null };
    }

    const order = await tx.order.findUniqueOrThrow({
      where: { id: opts.orderId },
      select: { userId: true, orderNumber: true, walletAmountUsed: true, phlebotomistId: true },
    });
    await tx.orderStatusLog.create({
      data: { orderId: opts.orderId, status: 'CANCELLED', note: opts.note, changedBy: opts.changedBy },
    });
    if (order.walletAmountUsed > 0) {
      await wallet.credit(tx, order.userId, order.walletAmountUsed, 'Refund for cancelled order ' + order.orderNumber, opts.orderId);
    }
    return { changed: true, walletRefunded: order.walletAmountUsed, phlebotomistId: order.phlebotomistId };
  });
}
