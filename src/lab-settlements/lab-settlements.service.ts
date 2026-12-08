import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type CartItemType, type LabFeeType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { settleOrder, type FeeRule, type SettlementLine } from './lab-settlement-math.js';

const BATCH = 200;
const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? 0 : Number(d));

export type SettlementTotals = {
  /** Positive → MD Path Lab owes the lab; negative → the lab owes MD Path Lab. */
  balancePaise: number;
  bookings: number;
  testsPaise: number;
  feePaise: number;
  labEarningPaise: number;
  heldByLabPaise: number;
  paidToLabPaise: number;
  paidByLabPaise: number;
  adjustmentsPaise: number;
};

type Entry = { type: string; amountPaise: number; testsPaise: number | null; feePaise: number | null; labEarningPaise: number | null; heldByLabPaise: number | null };

export function settlementTotals(entries: Entry[]): SettlementTotals {
  const t: SettlementTotals = { balancePaise: 0, bookings: 0, testsPaise: 0, feePaise: 0, labEarningPaise: 0, heldByLabPaise: 0, paidToLabPaise: 0, paidByLabPaise: 0, adjustmentsPaise: 0 };
  for (const e of entries) {
    t.balancePaise += e.amountPaise;
    const sign = e.type === 'ORDER' ? 1 : e.type === 'ORDER_REVERSAL' ? -1 : 0;
    if (sign) {
      t.bookings += sign;
      t.testsPaise += sign * (e.testsPaise ?? 0);
      t.feePaise += sign * (e.feePaise ?? 0);
      t.labEarningPaise += sign * (e.labEarningPaise ?? 0);
      t.heldByLabPaise += sign * (e.heldByLabPaise ?? 0);
    }
    if (e.type === 'PAYOUT_TO_LAB') t.paidToLabPaise += -e.amountPaise;
    if (e.type === 'PAYMENT_FROM_LAB') t.paidByLabPaise += e.amountPaise;
    if (e.type === 'ADJUSTMENT') t.adjustmentsPaise += e.amountPaise;
  }
  return t;
}

/**
 * What MD Path Lab and each partner lab owe each other (see LabLedgerEntry in schema.prisma). The job writes one
 * ORDER row per booking once its report is ready, and reverses it if the booking is later cancelled or fully
 * refunded; admin records the money that actually moves (either way) and adjustments.
 */
@Injectable()
export class LabSettlementsService {
  constructor(private readonly prisma: PrismaService) {}

  private async startsAt(): Promise<Date> {
    const s = await this.prisma.labSettlementSetting.upsert({ where: { id: 'default' }, create: { id: 'default' }, update: {} });
    return s.startsAt;
  }

  // ------------------------------------------------------------ the job

  async recordEarnings(): Promise<number> {
    const startsAt = await this.startsAt();
    const orders = await this.prisma.order.findMany({
      where: {
        labId: { not: null },
        status: 'REPORT_READY',
        paymentStatus: { not: 'REFUNDED' },
        createdAt: { gte: startsAt },
        labLedgerEntries: { none: { type: 'ORDER' } },
      },
      include: { items: true, phlebotomist: { select: { labId: true } } },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    if (!orders.length) return 0;
    const labIds = [...new Set(orders.map((o) => o.labId!))];
    const [labs, itemFees] = await Promise.all([
      this.prisma.lab.findMany({ where: { id: { in: labIds } }, select: { id: true, platformFeeType: true, platformFeeValue: true } }),
      this.prisma.labItemFee.findMany({ where: { labId: { in: labIds } } }),
    ]);
    const labRule = new Map(labs.map((l) => [l.id, { type: l.platformFeeType, value: num(l.platformFeeValue) } as FeeRule]));
    const itemRule = new Map(itemFees.map((f) => [`${f.labId}:${f.itemType}:${f.itemId}`, { type: f.feeType, value: num(f.feeValue) } as FeeRule]));

    let written = 0;
    for (const o of orders) {
      const labId = o.labId!;
      const lines: SettlementLine[] = o.items.map((i) => ({ itemType: i.itemType, itemId: i.itemId, name: i.itemName, priceRupees: i.price }));
      const s = settleOrder(
        {
          labId,
          lines,
          totalRupees: o.total,
          collectionFeeRupees: o.collectionFee,
          printingChargeRupees: o.printingCharge,
          refundedPaise: o.refundedPaise,
          paymentMethod: o.paymentMethod,
          collectionType: o.collectionType,
          collectionPaymentMode: o.collectionPaymentMode,
          collectedAmountRupees: o.collectedAmount,
          phlebotomistLabId: o.phlebotomist?.labId ?? null,
        },
        (line) => itemRule.get(`${labId}:${line.itemType}:${line.itemId}`) ?? labRule.get(labId) ?? { type: 'PERCENT', value: 0 },
      );
      try {
        await this.prisma.labLedgerEntry.create({
          data: {
            labId,
            type: 'ORDER',
            orderId: o.id,
            amountPaise: s.amountPaise,
            testsPaise: s.testsPaise,
            feePaise: s.feePaise,
            extrasPaise: s.extrasPaise,
            refundCutPaise: s.refundCutPaise,
            labEarningPaise: s.labEarningPaise,
            heldByLabPaise: s.heldByLabPaise,
            breakdown: s.breakdown as unknown as Prisma.InputJsonValue,
          },
        });
        written++;
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err; // already written
      }
    }
    return written;
  }

  async reverseCancelled(): Promise<number> {
    const rows = await this.prisma.labLedgerEntry.findMany({
      where: {
        type: 'ORDER',
        order: { OR: [{ status: 'CANCELLED' }, { paymentStatus: 'REFUNDED' }], labLedgerEntries: { none: { type: 'ORDER_REVERSAL' } } },
      },
      take: BATCH,
    });
    let n = 0;
    for (const e of rows) {
      try {
        await this.prisma.labLedgerEntry.create({
          data: {
            labId: e.labId,
            type: 'ORDER_REVERSAL',
            orderId: e.orderId,
            amountPaise: -e.amountPaise,
            testsPaise: e.testsPaise,
            feePaise: e.feePaise,
            extrasPaise: e.extrasPaise,
            refundCutPaise: e.refundCutPaise,
            labEarningPaise: e.labEarningPaise,
            heldByLabPaise: e.heldByLabPaise,
            note: 'Booking cancelled or fully refunded',
          },
        });
        n++;
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      }
    }
    return n;
  }

  // ------------------------------------------------------------ reading

  async overview() {
    const [labs, sums, startsAt] = await Promise.all([
      this.prisma.lab.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, status: true, platformFeeType: true, platformFeeValue: true, _count: { select: { itemFees: true } } } }),
      this.prisma.labLedgerEntry.groupBy({ by: ['labId', 'type'], _sum: { amountPaise: true, testsPaise: true, feePaise: true, labEarningPaise: true, heldByLabPaise: true }, _count: { _all: true } }),
      this.startsAt(),
    ]);
    return {
      startsAt,
      labs: labs.map((l) => {
        const rows = sums.filter((s) => s.labId === l.id);
        const entries: Entry[] = rows.map((r) => ({ type: r.type, amountPaise: r._sum.amountPaise ?? 0, testsPaise: r._sum.testsPaise, feePaise: r._sum.feePaise, labEarningPaise: r._sum.labEarningPaise, heldByLabPaise: r._sum.heldByLabPaise }));
        const totals = settlementTotals(entries);
        const orderRow = rows.find((r) => r.type === 'ORDER');
        const revRow = rows.find((r) => r.type === 'ORDER_REVERSAL');
        totals.bookings = (orderRow?._count._all ?? 0) - (revRow?._count._all ?? 0);
        return { id: l.id, name: l.name.trim(), status: l.status, fee: { type: l.platformFeeType, value: num(l.platformFeeValue) }, itemFeeCount: l._count.itemFees, totals };
      }),
    };
  }

  async labDetail(labId: string) {
    const lab = await this.prisma.lab.findUnique({ where: { id: labId }, select: { id: true, name: true, platformFeeType: true, platformFeeValue: true } });
    if (!lab) throw new NotFoundException('Lab not found');
    const [entries, itemFees, items, startsAt] = await Promise.all([
      this.prisma.labLedgerEntry.findMany({ where: { labId }, orderBy: { createdAt: 'desc' }, include: { order: { select: { id: true, orderNumber: true, paymentMethod: true, collectionType: true } } } }),
      this.prisma.labItemFee.findMany({ where: { labId } }),
      this.labItems(labId),
      this.startsAt(),
    ]);
    const fees = new Map(itemFees.map((f) => [`${f.itemType}:${f.itemId}`, { type: f.feeType, value: num(f.feeValue) }]));
    return {
      lab: { id: lab.id, name: lab.name.trim() },
      startsAt,
      fee: { type: lab.platformFeeType, value: num(lab.platformFeeValue) },
      items: items.map((i) => ({ ...i, fee: fees.get(`${i.itemType}:${i.itemId}`) ?? null })),
      totals: settlementTotals(entries),
      entries: entries.map((e) => ({
        id: e.id,
        type: e.type,
        amountPaise: e.amountPaise,
        testsPaise: e.testsPaise,
        feePaise: e.feePaise,
        extrasPaise: e.extrasPaise,
        refundCutPaise: e.refundCutPaise,
        labEarningPaise: e.labEarningPaise,
        heldByLabPaise: e.heldByLabPaise,
        breakdown: e.breakdown,
        utr: e.utr,
        note: e.note,
        createdAt: e.createdAt,
        order: e.order,
      })),
    };
  }

  /** The tests / packages / scans the lab does, with their list price (rupees). */
  private async labItems(labId: string) {
    const selected = await this.prisma.labCatalogueItem.findMany({ where: { labId } });
    const ids = (t: CartItemType) => selected.filter((s) => s.itemType === t).map((s) => s.itemId);
    const sel = { id: true, name: true, price: true } as const;
    const [parameters, profiles, packages, radiology] = await Promise.all([
      this.prisma.parameter.findMany({ where: { id: { in: ids('PARAMETER') } }, select: sel }),
      this.prisma.profile.findMany({ where: { id: { in: ids('PROFILE') } }, select: sel }),
      this.prisma.package.findMany({ where: { id: { in: ids('PACKAGE') } }, select: sel }),
      this.prisma.radiologyTest.findMany({ where: { id: { in: ids('RADIOLOGY') } }, select: sel }),
    ]);
    return [
      ...profiles.map((p) => ({ itemType: 'PROFILE' as const, itemId: p.id, name: p.name, price: p.price })),
      ...packages.map((p) => ({ itemType: 'PACKAGE' as const, itemId: p.id, name: p.name, price: p.price })),
      ...parameters.map((p) => ({ itemType: 'PARAMETER' as const, itemId: p.id, name: p.name, price: p.price })),
      ...radiology.map((p) => ({ itemType: 'RADIOLOGY' as const, itemId: p.id, name: p.name, price: p.price })),
    ].sort((a, b) => a.name.localeCompare(b.name));
  }

  // ------------------------------------------------------------ admin changes

  async setLabFee(labId: string, type: LabFeeType, value: number) {
    validateFee(type, value);
    await this.prisma.lab.update({ where: { id: labId }, data: { platformFeeType: type, platformFeeValue: new Prisma.Decimal(value) } }).catch(() => {
      throw new NotFoundException('Lab not found');
    });
    return this.labDetail(labId);
  }

  async setItemFee(labId: string, itemType: CartItemType, itemId: string, fee: { type: LabFeeType; value: number } | null) {
    if (!fee) {
      await this.prisma.labItemFee.deleteMany({ where: { labId, itemType, itemId } });
      return this.labDetail(labId);
    }
    validateFee(fee.type, fee.value);
    const offered = await this.prisma.labCatalogueItem.findUnique({ where: { labId_itemType_itemId: { labId, itemType, itemId } } });
    if (!offered) throw new BadRequestException('This lab does not do this test');
    const data = { feeType: fee.type, feeValue: new Prisma.Decimal(fee.value) };
    await this.prisma.labItemFee.upsert({ where: { labId_itemType_itemId: { labId, itemType, itemId } }, create: { labId, itemType, itemId, ...data }, update: data });
    return this.labDetail(labId);
  }

  async recordTransfer(labId: string, input: { direction: 'TO_LAB' | 'FROM_LAB'; amountRupees: number; utr: string; note?: string }, adminId: string) {
    const paise = Math.round(input.amountRupees * 100);
    if (paise <= 0) throw new BadRequestException('Enter an amount');
    await this.ensureLab(labId);
    await this.prisma.labLedgerEntry.create({
      data: {
        labId,
        type: input.direction === 'TO_LAB' ? 'PAYOUT_TO_LAB' : 'PAYMENT_FROM_LAB',
        amountPaise: input.direction === 'TO_LAB' ? -paise : paise,
        utr: input.utr,
        note: input.note?.trim() || null,
        createdBy: `admin:${adminId}`,
      },
    });
    return this.labDetail(labId);
  }

  async adjust(labId: string, amountRupees: number, reason: string, adminId: string) {
    await this.ensureLab(labId);
    await this.prisma.labLedgerEntry.create({ data: { labId, type: 'ADJUSTMENT', amountPaise: Math.round(amountRupees * 100), note: reason.trim(), createdBy: `admin:${adminId}` } });
    return this.labDetail(labId);
  }

  private async ensureLab(labId: string) {
    if (!(await this.prisma.lab.findUnique({ where: { id: labId }, select: { id: true } }))) throw new NotFoundException('Lab not found');
  }
}

function validateFee(type: LabFeeType, value: number) {
  if (!Number.isFinite(value) || value < 0) throw new BadRequestException('Enter a fee of 0 or more');
  if (type === 'PERCENT' && value > 100) throw new BadRequestException('A % fee cannot be more than 100');
}
