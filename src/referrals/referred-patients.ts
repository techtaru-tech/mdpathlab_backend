import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { writeAdminAudit, type AdminActor } from '../partners/admin/admin-audit.js';

/**
 * Patients a doctor / clinic brought in by QR or link, and the on/off switch admin and the partner's lab use for each.
 * Off = REVOKED: bookings from then on earn the partner no commission (past bookings keep what they were recorded
 * with). On = back to ACTIVE. Every change is written to the referral history and the audit log.
 */
export async function referredPatients(prisma: PrismaService, partnerId: string) {
  const rows = await prisma.patientReferral.findMany({
    where: { partnerId },
    orderBy: { boundAt: 'desc' },
    take: 500,
    include: { user: { select: { id: true, name: true, phone: true } }, _count: { select: { orderAttributions: true } } },
  });
  return rows.map((r) => ({
    userId: r.userId,
    name: r.user.name,
    phone: r.user.phone,
    source: r.source,
    status: r.status,
    enabled: r.status === 'ACTIVE',
    boundAt: r.boundAt,
    bookings: r._count.orderAttributions,
  }));
}

/** `labId` set = a lab is asking: the patient's doctor / clinic must belong to that lab. */
export async function setReferralEnabled(prisma: PrismaService, userId: string, enabled: boolean, actor: AdminActor, labId?: string) {
  const to = enabled ? ('ACTIVE' as const) : ('REVOKED' as const);
  const reason = enabled ? 'Referral turned on' : 'Referral turned off';
  await prisma.$transaction(async (tx) => {
    const referral = await tx.patientReferral.findUnique({ where: { userId }, include: { partner: { select: { labId: true } } } });
    if (!referral || (labId !== undefined && referral.partner.labId !== labId)) throw new NotFoundException('This patient has no referral');
    if (referral.status === to) throw new BadRequestException(enabled ? 'This referral is already on' : 'This referral is already off');
    const changed = await tx.patientReferral.updateMany({ where: { id: referral.id, status: referral.status }, data: { status: to } });
    if (changed.count !== 1) throw new ConflictException('This referral was just changed — refresh and try again');
    await tx.patientReferralEvent.create({
      data: {
        patientReferralId: referral.id,
        userId,
        event: enabled ? 'RESTORED' : 'REVOKED',
        fromStatus: referral.status,
        toStatus: to,
        reason,
        actorType: 'ADMIN',
        actorId: actor.sub,
        actorLabel: actor.email,
      },
    });
    await writeAdminAudit(tx, actor, {
      action: enabled ? 'REFERRAL_RESTORE' : 'REFERRAL_REVOKE',
      entityType: 'PatientReferral',
      entityId: referral.id,
      reason,
      before: { status: referral.status },
      after: { status: to },
    });
  });
  return { userId, status: to, enabled };
}
