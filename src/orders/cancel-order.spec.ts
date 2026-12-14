import { BadRequestException } from '@nestjs/common';
import { assertCancellable, cancelOrderOnce, isCancellable } from './cancel-order';

function setup(status: string, claimedCount: number) {
  const tx = {
    order: {
      updateMany: jest.fn().mockResolvedValue({ count: claimedCount }),
      findUnique: jest.fn().mockResolvedValue({ status }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ userId: 'u1', orderNumber: 'MDP-1', walletAmountUsed: 100, phlebotomistId: 'p1' }),
    },
    orderStatusLog: { create: jest.fn() },
  };
  const prisma = { $transaction: jest.fn((cb: (t: typeof tx) => unknown) => cb(tx)) };
  const wallet = { credit: jest.fn() };
  return { tx, prisma, wallet };
}

describe('cancel rule — only before the sample is collected', () => {
  it.each(['PENDING_PAYMENT', 'CONFIRMED', 'PHLEBOTOMIST_ASSIGNED'])('%s can be cancelled', (status) => {
    expect(isCancellable(status)).toBe(true);
    expect(() => assertCancellable(status)).not.toThrow();
  });

  it.each([
    ['SAMPLE_COLLECTED', 'sample has already been collected'],
    ['IN_LAB', 'already in the lab'],
    ['REPORT_READY', 'report has already been released'],
  ])('%s cannot be cancelled', (status, words) => {
    expect(isCancellable(status)).toBe(false);
    expect(() => assertCancellable(status)).toThrow(BadRequestException);
    expect(() => assertCancellable(status)).toThrow(words);
  });

  it('an already cancelled booking says so', () => {
    expect(() => assertCancellable('CANCELLED')).toThrow('already cancelled');
  });
});

describe('cancelOrderOnce', () => {
  it('only flips a booking that is still cancellable, and refunds the wallet', async () => {
    const { tx, prisma, wallet } = setup('CONFIRMED', 1);
    const out = await cancelOrderOnce(prisma as never, wallet as never, { orderId: 'o1', note: 'x', changedBy: 'admin' });

    expect(tx.order.updateMany.mock.calls[0][0].where.status).toEqual({ in: ['PENDING_PAYMENT', 'CONFIRMED', 'PHLEBOTOMIST_ASSIGNED'] });
    expect(out).toEqual({ changed: true, walletRefunded: 100, phlebotomistId: 'p1' });
    expect(wallet.credit).toHaveBeenCalledTimes(1);
  });

  it('refuses a booking whose report is out — nothing logged, nothing refunded', async () => {
    const { tx, prisma, wallet } = setup('REPORT_READY', 0);
    await expect(cancelOrderOnce(prisma as never, wallet as never, { orderId: 'o1', note: 'x', changedBy: 'admin' })).rejects.toThrow(
      'report has already been released',
    );
    expect(tx.orderStatusLog.create).not.toHaveBeenCalled();
    expect(wallet.credit).not.toHaveBeenCalled();
  });

  it('a booking already cancelled returns changed:false', async () => {
    const { prisma, wallet } = setup('CANCELLED', 0);
    const out = await cancelOrderOnce(prisma as never, wallet as never, { orderId: 'o1', note: 'x', changedBy: 'admin' });
    expect(out.changed).toBe(false);
    expect(wallet.credit).not.toHaveBeenCalled();
  });
});
