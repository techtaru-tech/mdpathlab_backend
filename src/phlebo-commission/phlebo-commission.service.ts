import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type PhleboCommissionSetting, type WithdrawalStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { BankCrypto } from '../payouts/bank-crypto.js';
import { ledgerTotals, rateToBasisPoints, withdrawalBlocker } from '../payouts/commission-policy.js';

type Db = Prisma.TransactionClient | PrismaService;

/** Who is managing: admin (every phlebotomist) or a lab (only its own phlebotomists). */
export type PhleboManager = { kind: 'admin'; id: string } | { kind: 'lab'; labId: string };

const OPEN: WithdrawalStatus[] = ['REQUESTED', 'APPROVED'];
const BATCH = 200;

const actorOf = (m: PhleboManager) => (m.kind === 'admin' ? `admin:${m.id}` : `lab:${m.labId}`);

/** Commission on the add-on lines: price × rate, in paise (rate kept exact through basis points). */
export function addOnCommissionPaise(priceRupees: number, ratePercent: Prisma.Decimal | number | string): number {
  return Math.round((priceRupees * 100 * rateToBasisPoints(ratePercent)) / 10_000);
}

/**
 * Phlebotomist commission: a phlebotomist earns a % of the add-on tests they add at the patient's door (an OrderAddOn
 * the patient confirmed) once the booking's report is ready. The amount is withdrawable after the hold period; the
 * phlebotomist asks for a withdrawal from the app and their lab (or admin, for central phlebotomists) approves it,
 * transfers the money and records the UTR. Admin can see and do everything a lab can, for every phlebotomist.
 *
 * Rate, in order: the phlebotomist's own %, their lab's default %, the admin default % (0 = no commission).
 * Written after the fact by the sweep (PhleboCommissionSweeper) — booking, add-on and report code know nothing of it.
 */
@Injectable()
export class PhleboCommissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: BankCrypto,
  ) {}

  settings(db: Db = this.prisma): Promise<PhleboCommissionSetting> {
    return db.phleboCommissionSetting.upsert({ where: { id: 'default' }, create: { id: 'default' }, update: {} });
  }

  private lock(tx: Prisma.TransactionClient, phlebotomistId: string) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'phlebo-wallet:' + phlebotomistId}, 0))`;
  }

  /** The % a phlebotomist earns now: own rate, else their lab's default, else the admin default. */
  async rateFor(phlebotomistId: string, db: Db = this.prisma): Promise<{ ratePercent: number; source: 'OWN' | 'LAB' | 'DEFAULT' }> {
    const p = await db.phlebotomist.findUnique({ where: { id: phlebotomistId }, select: { commissionPercent: true, lab: { select: { phleboCommissionPercent: true } } } });
    if (p?.commissionPercent != null) return { ratePercent: Number(p.commissionPercent), source: 'OWN' };
    if (p?.lab?.phleboCommissionPercent != null) return { ratePercent: Number(p.lab.phleboCommissionPercent), source: 'LAB' };
    return { ratePercent: Number((await this.settings(db)).defaultPercent), source: 'DEFAULT' };
  }

  async totals(phlebotomistId: string, db: Db = this.prisma) {
    const [byType, pending] = await Promise.all([
      db.phleboCommissionEntry.groupBy({ by: ['type'], where: { phlebotomistId }, _sum: { amountPaise: true } }),
      db.phleboCommissionEntry.aggregate({ where: { phlebotomistId, type: 'EARNING', availableAt: { gt: new Date() } }, _sum: { amountPaise: true } }),
    ]);
    return ledgerTotals(Object.fromEntries(byType.map((r) => [r.type, r._sum.amountPaise ?? 0])), pending._sum.amountPaise ?? 0);
  }

  // ---------------------------------------------------------------- the sweep

  /** Fix the rate on every confirmed add-on that has none yet (soon after the patient confirms). */
  async recordRates(): Promise<number> {
    const addOns = await this.prisma.orderAddOn.findMany({ where: { status: 'CONFIRMED', commissionPercent: null }, take: BATCH, select: { id: true, phlebotomistId: true } });
    let n = 0;
    for (const a of addOns) {
      const { ratePercent } = await this.rateFor(a.phlebotomistId);
      n += (await this.prisma.orderAddOn.updateMany({ where: { id: a.id, commissionPercent: null }, data: { commissionPercent: new Prisma.Decimal(ratePercent) } })).count;
    }
    return n;
  }

  /** One earning per confirmed add-on once the booking's report is ready (not refunded), on the add-on lines' price. */
  async recordEarnings(): Promise<number> {
    const settings = await this.settings();
    const addOns = await this.prisma.orderAddOn.findMany({
      where: {
        status: 'CONFIRMED',
        commissionPercent: { gt: 0 },
        order: { status: 'REPORT_READY', paymentStatus: { not: 'REFUNDED' } },
      },
      take: BATCH,
      select: { id: true, orderId: true, phlebotomistId: true, commissionPercent: true, orderItems: { select: { itemName: true, price: true } } },
    });
    if (addOns.length === 0) return 0;
    const done = new Set(
      (await this.prisma.phleboCommissionEntry.findMany({ where: { addOnId: { in: addOns.map((a) => a.id) }, type: 'EARNING' }, select: { addOnId: true } })).map((e) => e.addOnId),
    );
    const availableAt = new Date(Date.now() + settings.holdDays * 24 * 3600_000);
    const data: Prisma.PhleboCommissionEntryCreateManyInput[] = [];
    for (const a of addOns) {
      if (done.has(a.id) || a.orderItems.length === 0) continue;
      const baseRupees = a.orderItems.reduce((s, i) => s + i.price, 0);
      const amountPaise = addOnCommissionPaise(baseRupees, a.commissionPercent!);
      if (amountPaise <= 0) continue;
      data.push({
        phlebotomistId: a.phlebotomistId,
        type: 'EARNING',
        amountPaise,
        orderId: a.orderId,
        addOnId: a.id,
        baseRupees,
        ratePercent: a.commissionPercent,
        breakdown: a.orderItems.map((i) => ({ name: i.itemName, priceRupees: i.price })) as unknown as Prisma.InputJsonValue,
        availableAt,
      });
    }
    if (data.length === 0) return 0;
    return (await this.prisma.phleboCommissionEntry.createMany({ data, skipDuplicates: true })).count;
  }

  /** An earned add-on whose booking was later cancelled or fully refunded is reversed in full, once. */
  async reverseCancelled(): Promise<number> {
    const earned = await this.prisma.phleboCommissionEntry.findMany({
      where: { type: 'EARNING', order: { OR: [{ status: 'CANCELLED' }, { paymentStatus: 'REFUNDED' }] } },
      take: BATCH,
      select: { phlebotomistId: true, amountPaise: true, orderId: true, addOnId: true },
    });
    if (earned.length === 0) return 0;
    const data: Prisma.PhleboCommissionEntryCreateManyInput[] = earned.map((e) => ({
      phlebotomistId: e.phlebotomistId,
      type: 'REVERSAL',
      amountPaise: -e.amountPaise,
      orderId: e.orderId,
      addOnId: e.addOnId,
      note: 'Booking cancelled or refunded',
    }));
    return (await this.prisma.phleboCommissionEntry.createMany({ data, skipDuplicates: true })).count;
  }

  // ---------------------------------------------------------------- phlebotomist (app)

  async earnings(phlebotomistId: string) {
    const [settings, rate, totals, paidOut, open, bank, entries, withdrawals] = await Promise.all([
      this.settings(),
      this.rateFor(phlebotomistId),
      this.totals(phlebotomistId),
      this.prisma.phleboWithdrawal.aggregate({ where: { phlebotomistId, status: 'PAID' }, _sum: { amountPaise: true } }),
      this.prisma.phleboWithdrawal.findFirst({ where: { phlebotomistId, status: { in: OPEN } }, select: { id: true } }),
      this.prisma.phleboBankAccount.findUnique({ where: { phlebotomistId }, select: { accountHolderName: true, accountLast4: true, ifsc: true, updatedAt: true } }),
      this.prisma.phleboCommissionEntry.findMany({
        where: { phlebotomistId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { id: true, type: true, amountPaise: true, baseRupees: true, ratePercent: true, breakdown: true, availableAt: true, note: true, createdAt: true, order: { select: { orderNumber: true } } },
      }),
      this.prisma.phleboWithdrawal.findMany({
        where: { phlebotomistId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, amountPaise: true, status: true, accountLast4: true, utr: true, note: true, createdAt: true, decidedAt: true, paidAt: true },
      }),
    ]);
    const maxRupees = Math.floor(Math.max(0, totals.availablePaise) / 100);
    const blocker = withdrawalBlocker({
      enabled: true,
      partnerApproved: true,
      hasBankAccount: Boolean(bank),
      hasOpenWithdrawal: Boolean(open),
      availablePaise: totals.availablePaise,
      amountPaise: maxRupees * 100,
      minWithdrawalRupees: settings.minWithdrawalRupees,
    });
    return {
      ratePercent: rate.ratePercent,
      holdDays: settings.holdDays,
      minWithdrawalRupees: settings.minWithdrawalRupees,
      totals: { ...totals, paidOutPaise: paidOut._sum.amountPaise ?? 0 },
      maxWithdrawalRupees: maxRupees,
      canWithdraw: blocker === null,
      withdrawBlockedReason: blocker,
      bankAccount: bank,
      entries: entries.map((e) => ({
        id: e.id,
        type: e.type,
        amountPaise: e.amountPaise,
        orderNumber: e.order?.orderNumber ?? null,
        baseRupees: e.baseRupees,
        ratePercent: e.ratePercent == null ? null : Number(e.ratePercent),
        tests: Array.isArray(e.breakdown) ? (e.breakdown as { name: string; priceRupees: number }[]) : [],
        availableAt: e.availableAt,
        note: e.note,
        createdAt: e.createdAt,
      })),
      withdrawals,
    };
  }

  async saveBankAccount(phlebotomistId: string, dto: { accountHolderName: string; accountNumber: string; ifsc: string }) {
    const last4 = dto.accountNumber.slice(-4);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, phlebotomistId);
      if (await tx.phleboWithdrawal.findFirst({ where: { phlebotomistId, status: { in: OPEN } }, select: { id: true } })) {
        throw new BadRequestException('You cannot change your bank account while a withdrawal is in progress');
      }
      const data = { accountHolderName: dto.accountHolderName, accountNumberEnc: this.crypto.encrypt(dto.accountNumber), accountLast4: last4, ifsc: dto.ifsc };
      await tx.phleboBankAccount.upsert({ where: { phlebotomistId }, create: { phlebotomistId, ...data }, update: data });
    });
    return this.earnings(phlebotomistId);
  }

  async requestWithdrawal(phlebotomistId: string, amountRupees: number) {
    const amountPaise = amountRupees * 100;
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, phlebotomistId);
        const [settings, bank, open, totals] = await Promise.all([
          this.settings(tx),
          tx.phleboBankAccount.findUnique({ where: { phlebotomistId } }),
          tx.phleboWithdrawal.findFirst({ where: { phlebotomistId, status: { in: OPEN } }, select: { id: true } }),
          this.totals(phlebotomistId, tx),
        ]);
        const blocker = withdrawalBlocker({
          enabled: true,
          partnerApproved: true,
          hasBankAccount: Boolean(bank),
          hasOpenWithdrawal: Boolean(open),
          availablePaise: totals.availablePaise,
          amountPaise,
          minWithdrawalRupees: settings.minWithdrawalRupees,
        });
        if (blocker) throw new BadRequestException(blocker);
        const w = await tx.phleboWithdrawal.create({
          data: { phlebotomistId, amountPaise, accountHolderName: bank!.accountHolderName, accountNumberEnc: bank!.accountNumberEnc, accountLast4: bank!.accountLast4, ifsc: bank!.ifsc },
        });
        // The amount leaves the balance at once, so it can't be asked for twice.
        await tx.phleboCommissionEntry.create({ data: { phlebotomistId, type: 'WITHDRAWAL', amountPaise: -amountPaise, withdrawalId: w.id } });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException('You already have a withdrawal in progress');
      throw err;
    }
    return this.earnings(phlebotomistId);
  }

  async cancelWithdrawal(phlebotomistId: string, withdrawalId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, phlebotomistId);
      const w = await tx.phleboWithdrawal.findFirst({ where: { id: withdrawalId, phlebotomistId } });
      if (!w) throw new NotFoundException('Withdrawal not found');
      const changed = await tx.phleboWithdrawal.updateMany({ where: { id: w.id, status: 'REQUESTED' }, data: { status: 'CANCELLED', decidedAt: new Date() } });
      if (changed.count !== 1) throw new BadRequestException('Only a request that has not been approved yet can be cancelled');
      await tx.phleboCommissionEntry.create({ data: { phlebotomistId, type: 'WITHDRAWAL_RETURNED', amountPaise: w.amountPaise, withdrawalId: w.id, note: 'Withdrawal cancelled' } });
    });
    return this.earnings(phlebotomistId);
  }

  // ---------------------------------------------------------------- lab / admin

  private scope(m: PhleboManager): Prisma.PhlebotomistWhereInput {
    return m.kind === 'lab' ? { labId: m.labId } : {};
  }

  private async ownPhlebotomist(m: PhleboManager, phlebotomistId: string) {
    const p = await this.prisma.phlebotomist.findUnique({ where: { id: phlebotomistId }, select: { id: true, labId: true } });
    if (!p || (m.kind === 'lab' && p.labId !== m.labId)) throw new NotFoundException('Phlebotomist not found');
    return p;
  }

  /** Each phlebotomist with their rate and balance, plus the lab's (or admin's) default rate. */
  async managerOverview(m: PhleboManager) {
    const [settings, lab, phlebos] = await Promise.all([
      this.settings(),
      m.kind === 'lab' ? this.prisma.lab.findUnique({ where: { id: m.labId }, select: { phleboCommissionPercent: true } }) : null,
      this.prisma.phlebotomist.findMany({
        where: { ...this.scope(m), deletedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, employeeCode: true, status: true, commissionPercent: true, user: { select: { name: true, phone: true } }, lab: { select: { id: true, name: true, phleboCommissionPercent: true } } },
      }),
    ]);
    const ids = phlebos.map((p) => p.id);
    const [sums, pending] = await Promise.all([
      this.prisma.phleboCommissionEntry.groupBy({ by: ['phlebotomistId', 'type'], where: { phlebotomistId: { in: ids } }, _sum: { amountPaise: true } }),
      this.prisma.phleboCommissionEntry.groupBy({ by: ['phlebotomistId'], where: { phlebotomistId: { in: ids }, type: 'EARNING', availableAt: { gt: new Date() } }, _sum: { amountPaise: true } }),
    ]);
    const defaultPercent = Number(settings.defaultPercent);
    return {
      // The default for phlebotomists with no own rate: the lab's (lab portal) or the admin one (central phlebotomists).
      defaultPercent: m.kind === 'lab' ? (lab?.phleboCommissionPercent == null ? null : Number(lab.phleboCommissionPercent)) : defaultPercent,
      adminDefaultPercent: defaultPercent,
      holdDays: settings.holdDays,
      minWithdrawalRupees: settings.minWithdrawalRupees,
      phlebotomists: phlebos.map((p) => {
        const byType = Object.fromEntries(sums.filter((s) => s.phlebotomistId === p.id).map((s) => [s.type, s._sum.amountPaise ?? 0]));
        const t = ledgerTotals(byType, pending.find((s) => s.phlebotomistId === p.id)?._sum.amountPaise ?? 0);
        const own = p.commissionPercent == null ? null : Number(p.commissionPercent);
        const labDefault = p.lab?.phleboCommissionPercent == null ? null : Number(p.lab.phleboCommissionPercent);
        return {
          id: p.id,
          name: p.user.name,
          phone: p.user.phone,
          employeeCode: p.employeeCode,
          status: p.status,
          lab: p.lab ? { id: p.lab.id, name: p.lab.name.trim() } : null,
          ownPercent: own,
          effectivePercent: own ?? labDefault ?? defaultPercent,
          totals: t,
        };
      }),
    };
  }

  /** A phlebotomist's own % (null = use the default). */
  async setPhleboRate(m: PhleboManager, phlebotomistId: string, ratePercent: number | null) {
    await this.ownPhlebotomist(m, phlebotomistId);
    await this.prisma.phlebotomist.update({ where: { id: phlebotomistId }, data: { commissionPercent: ratePercent == null ? null : new Prisma.Decimal(ratePercent) } });
    return this.managerOverview(m);
  }

  /** The lab's default % for its phlebotomists (lab portal), or for admin the default for central phlebotomists. */
  async setDefaultRate(m: PhleboManager, ratePercent: number | null) {
    if (m.kind === 'lab') {
      await this.prisma.lab.update({ where: { id: m.labId }, data: { phleboCommissionPercent: ratePercent == null ? null : new Prisma.Decimal(ratePercent) } });
    } else {
      await this.settings();
      await this.prisma.phleboCommissionSetting.update({ where: { id: 'default' }, data: { defaultPercent: new Prisma.Decimal(ratePercent ?? 0) } });
    }
    return this.managerOverview(m);
  }

  /** Admin only: hold period and minimum withdrawal. */
  async updateSettings(dto: { holdDays?: number; minWithdrawalRupees?: number }) {
    await this.settings();
    await this.prisma.phleboCommissionSetting.update({ where: { id: 'default' }, data: dto });
    return this.settings();
  }

  async ledger(m: PhleboManager, phlebotomistId: string) {
    await this.ownPhlebotomist(m, phlebotomistId);
    const [p, totals, entries] = await Promise.all([
      this.prisma.phlebotomist.findUnique({ where: { id: phlebotomistId }, select: { id: true, employeeCode: true, user: { select: { name: true, phone: true } }, bankAccount: { select: { accountHolderName: true, accountLast4: true, ifsc: true } } } }),
      this.totals(phlebotomistId),
      this.prisma.phleboCommissionEntry.findMany({
        where: { phlebotomistId },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: { id: true, type: true, amountPaise: true, baseRupees: true, ratePercent: true, breakdown: true, availableAt: true, note: true, createdAt: true, order: { select: { id: true, orderNumber: true } } },
      }),
    ]);
    return { phlebotomist: p, totals, entries };
  }

  async withdrawals(m: PhleboManager, status: WithdrawalStatus | undefined, page = 1) {
    const pageSize = 25;
    const where: Prisma.PhleboWithdrawalWhereInput = { ...(status ? { status } : {}), ...(m.kind === 'lab' ? { phlebotomist: { labId: m.labId } } : {}) };
    const [items, total, counts] = await Promise.all([
      this.prisma.phleboWithdrawal.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, amountPaise: true, status: true, accountHolderName: true, accountLast4: true, ifsc: true, utr: true, createdAt: true, decidedAt: true, paidAt: true,
          phlebotomist: { select: { id: true, employeeCode: true, user: { select: { name: true, phone: true } }, lab: { select: { id: true, name: true } } } },
        },
      }),
      this.prisma.phleboWithdrawal.count({ where }),
      this.prisma.phleboWithdrawal.groupBy({ by: ['status'], where: m.kind === 'lab' ? { phlebotomist: { labId: m.labId } } : {}, _count: { _all: true } }),
    ]);
    return { items, total, page, pageSize, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) };
  }

  /** One withdrawal with the full account number (for the transfer). */
  async withdrawal(m: PhleboManager, id: string) {
    const w = await this.prisma.phleboWithdrawal.findUnique({
      where: { id },
      include: { phlebotomist: { select: { id: true, labId: true, employeeCode: true, status: true, user: { select: { name: true, phone: true } } } } },
    });
    if (!w) throw new NotFoundException('Withdrawal not found');
    if (m.kind === 'lab' && w.phlebotomist.labId !== m.labId) throw new ForbiddenException('This withdrawal belongs to another lab');
    let accountNumber: string | null = null;
    try {
      accountNumber = this.crypto.decrypt(w.accountNumberEnc);
    } catch {
      accountNumber = null;
    }
    const { accountNumberEnc: _enc, ...rest } = w;
    return { ...rest, accountNumber, totals: await this.totals(w.phlebotomistId) };
  }

  private async decide(m: PhleboManager, id: string, from: WithdrawalStatus[], to: 'APPROVED' | 'REJECTED' | 'PAID', extra: { utr?: string; reason?: string }) {
    const w = await this.withdrawal(m, id);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, w.phlebotomistId);
      const now = new Date();
      const changed = await tx.phleboWithdrawal.updateMany({
        where: { id, status: { in: from } },
        data: { status: to, decidedBy: actorOf(m), decidedAt: now, ...(to === 'PAID' ? { paidAt: now, utr: extra.utr } : {}), ...(extra.reason ? { note: extra.reason } : {}) },
      });
      if (changed.count !== 1) throw new ConflictException('This withdrawal has already been handled — refresh and try again');
      if (to === 'REJECTED') {
        await tx.phleboCommissionEntry.create({ data: { phlebotomistId: w.phlebotomistId, type: 'WITHDRAWAL_RETURNED', amountPaise: w.amountPaise, withdrawalId: id, note: 'Withdrawal not processed', createdBy: actorOf(m) } });
      }
    });
    return this.withdrawal(m, id);
  }

  approve(m: PhleboManager, id: string) {
    return this.decide(m, id, ['REQUESTED'], 'APPROVED', {});
  }

  reject(m: PhleboManager, id: string, reason: string) {
    return this.decide(m, id, ['REQUESTED', 'APPROVED'], 'REJECTED', { reason });
  }

  markPaid(m: PhleboManager, id: string, utr: string) {
    return this.decide(m, id, ['APPROVED'], 'PAID', { utr });
  }

  /** A manual credit (+) or debit (−) on a phlebotomist's balance, with a reason. */
  async adjust(m: PhleboManager, phlebotomistId: string, amountRupees: number, reason: string) {
    await this.ownPhlebotomist(m, phlebotomistId);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, phlebotomistId);
      await tx.phleboCommissionEntry.create({ data: { phlebotomistId, type: 'ADJUSTMENT', amountPaise: Math.round(amountRupees * 100), note: reason, createdBy: actorOf(m) } });
    });
    return this.ledger(m, phlebotomistId);
  }
}
