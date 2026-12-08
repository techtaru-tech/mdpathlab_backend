import { BadRequestException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { REFERRAL_POLICY_VERSION } from './referral-policy.js';

/**
 * "Referred by" on a booking admin or a lab makes for a patient: the doctor / clinic who sent the patient earns their
 * usual commission on it (OrderReferralAttribution, read by the commission job), whatever referral link the patient
 * otherwise has. Optional — no referrer, no attribution written here (a patient on a referral link stays that
 * partner's through the usual snapshot job).
 */

/** Approved doctors and clinics to pick from. A lab sees its own partners and the ones admin manages. */
export async function referrerOptions(prisma: PrismaClient, labId?: string) {
  const rows = await prisma.referralPartner.findMany({
    where: { status: 'APPROVED', ...(labId ? { OR: [{ labId }, { labId: null }] } : {}) },
    select: { id: true, type: true, displayName: true, phone: true },
    orderBy: { displayName: 'asc' },
    take: 1000,
  });
  return rows.map((r) => ({ id: r.id, type: r.type, name: r.displayName?.trim() || 'Unnamed', phoneLast4: r.phone.slice(-4) }));
}

export async function attachReferrer(
  tx: Prisma.TransactionClient,
  input: { partnerId: string; labId?: string; orderId: string; userId: string; orderCreatedAt: Date; recordedBy: 'ADMIN_BOOKING' | 'LAB_BOOKING' },
) {
  const partner = await tx.referralPartner.findUnique({ where: { id: input.partnerId }, select: { status: true, labId: true } });
  if (!partner || partner.status !== 'APPROVED') throw new BadRequestException('Choose an approved doctor or clinic as the referrer');
  if (input.labId && partner.labId && partner.labId !== input.labId) throw new BadRequestException('Choose an approved doctor or clinic as the referrer');
  await tx.orderReferralAttribution.create({
    data: {
      orderId: input.orderId,
      userId: input.userId,
      partnerId: input.partnerId,
      patientReferralId: null,
      bookedByPartner: false,
      referralStatusAtBooking: 'ACTIVE',
      partnerStatusAtBooking: 'APPROVED',
      policyVersion: REFERRAL_POLICY_VERSION,
      orderCreatedAt: input.orderCreatedAt,
      recordedBy: input.recordedBy,
    },
  });
}
