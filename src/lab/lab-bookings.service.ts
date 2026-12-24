import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../auth/auth.service.js';
import { isPastIstSlot } from '../common/ist-time.js';
import { OrdersService } from '../orders/orders.service.js';
import type { LabCreateBookingDto, PartnerQuoteDto } from '../partner-bookings/dto/partner-booking.dto.js';
import { attachReferrer, referrerOptions } from '../referrals/booking-referrer.js';
import type { UpsertAddressDto } from '../patients/dto/upsert-address.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** The patient's consent, as a token: which lab, which patient, for how long. */
type LabPatientTokenPayload = { type: 'lab-patient'; sub: string; userId: string; phone: string };
const PATIENT_TOKEN_SECONDS = 30 * 60;

const masked = (phone: string) => `••••••${phone.slice(-4)}`;

/**
 * Lab portal → Bookings → "Create booking": the lab books tests for a patient (walk-in, or on the phone). Same steps
 * as a partner booking — the patient's mobile is verified with an OTP they read out, then the usual pricing and slot
 * checks — but the booking always goes to this lab (it must offer the tests and, for home collection, cover the
 * pincode). Paid at collection. With an optional "Referred by" doctor / clinic, that partner earns their commission on
 * it; without one, a patient who came through a doctor's referral link stays that doctor's as usual.
 */
@Injectable()
export class LabBookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly orders: OrdersService,
    private readonly jwt: JwtService,
  ) {}

  /** The lab's own walk-in centre (a centre visit booked here is at this lab), as a one-item list like the nearby list. */
  async ownCentre(labId: string) {
    const c = await this.prisma.collectionCenter.findUnique({
      where: { labId },
      select: { id: true, name: true, address: true, phone: true, lat: true, lng: true, status: true, lab: { select: { status: true } } },
    });
    // The lab's own centre, even if it isn't listed for customers yet (no address on the lab) — the lab is booking a
    // walk-in at its own premises. Only an inactive lab has none.
    if (!c || c.lab?.status !== 'ACTIVE') return [];
    const { status: _s, lab: _l, ...centre } = c;
    return [{ ...centre, address: centre.address || 'At your lab', distanceKm: null, inYourArea: true }];
  }

  /** Step 1: an OTP to the patient's mobile (the same message the patient gets to log in). */
  async sendPatientOtp(phone: string) {
    const user = await this.prisma.user.findUnique({ where: { phone }, select: { status: true, role: true } });
    if (user && user.status !== 'ACTIVE') throw new ForbiddenException('This patient account is not active — please contact MD Path Lab');
    if (user && user.role !== 'PATIENT') throw new BadRequestException('This number cannot be used for a patient booking');
    const sent = await this.auth.requestOtp(phone);
    return { ...sent, message: `OTP sent to ${masked(phone)}. Ask the patient to read it out.` };
  }

  /** Step 2: the patient's OTP → their account (opened if new) and a 30-minute token to book for them. */
  async verifyPatient(labId: string, phone: string, otp: string, name?: string) {
    await this.auth.verifyPhoneOtp(phone, otp);
    let { user, created } = await this.auth.findOrCreatePatient(phone);
    if (user.role !== 'PATIENT') throw new BadRequestException('This number cannot be used for a patient booking');
    if (name && !user.name) user = await this.prisma.user.update({ where: { id: user.id }, data: { name } });
    const payload: LabPatientTokenPayload = { type: 'lab-patient', sub: labId, userId: user.id, phone };
    return {
      patientToken: await this.jwt.signAsync(payload, { expiresIn: PATIENT_TOKEN_SECONDS }),
      expiresInSeconds: PATIENT_TOKEN_SECONDS,
      patient: { name: user.name, phone, newAccount: created },
      addresses: await this.addresses(user.id),
    };
  }

  private async patientFrom(labId: string, token: string): Promise<{ userId: string }> {
    let payload: LabPatientTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<LabPatientTokenPayload>(token);
    } catch {
      throw new ForbiddenException("The patient's verification has expired — send a new OTP");
    }
    if (payload.type !== 'lab-patient' || payload.sub !== labId) throw new ForbiddenException("Verify the patient's mobile number again");
    const user = await this.prisma.user.findUnique({ where: { id: payload.userId }, select: { status: true, deletedAt: true } });
    if (!user || user.status !== 'ACTIVE' || user.deletedAt) throw new ForbiddenException('This patient account is not active');
    return { userId: payload.userId };
  }

  private addresses(userId: string) {
    return this.prisma.address.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, label: true, houseNo: true, line1: true, line2: true, landmark: true, city: true, state: true, pincode: true, phone: true, isDefault: true },
    });
  }

  /** A new address on the patient's account (they see it in their own app too). */
  async addAddress(labId: string, token: string, dto: UpsertAddressDto) {
    const { userId } = await this.patientFrom(labId, token);
    if (dto.isDefault) await this.prisma.address.updateMany({ where: { userId }, data: { isDefault: false } });
    const created = await this.prisma.address.create({ data: { ...dto, phone: dto.phone ?? dto.receiverPhone, userId } });
    return { address: created, addresses: await this.addresses(userId) };
  }

  private price(labId: string, userId: string, dto: PartnerQuoteDto) {
    return this.orders.priceOrder(userId, dto.items, dto.collectionType, dto.addressId, dto.collectionCenterId, undefined, false, undefined, undefined, {
      printedReport: dto.printedReport,
      labId,
    });
  }

  async quote(labId: string, dto: PartnerQuoteDto) {
    const { userId } = await this.patientFrom(labId, dto.patientToken);
    const p = await this.price(labId, userId, dto);
    const lab = await this.prisma.lab.findUnique({ where: { id: labId }, select: { name: true } });
    return {
      items: p.resolvedItems.map(({ cartItem, catalogueItem }) => ({ itemType: cartItem.itemType, itemId: cartItem.itemId, name: catalogueItem.name, mrp: catalogueItem.mrp, price: catalogueItem.price })),
      subtotal: p.subtotal,
      discount: p.discount,
      collectionFee: p.collectionFee,
      collectionDistanceKm: p.collectionDistanceKm,
      printedReport: p.printedReport,
      printedReportTerms: p.printedReportTerms,
      withinRange: p.withinRange,
      total: p.total,
      labName: lab?.name ?? null,
    };
  }

  referrers(labId: string) {
    return referrerOptions(this.prisma as never, labId);
  }

  async create(labId: string, dto: LabCreateBookingDto) {
    const { userId } = await this.patientFrom(labId, dto.patientToken);
    const slot = await this.prisma.slot.findUnique({ where: { id: dto.slotId } });
    if (!slot || !slot.isActive) throw new BadRequestException('Selected slot is not available');
    if (isPastIstSlot(dto.scheduledDate, slot.startTime)) throw new BadRequestException('This slot has already passed — choose an upcoming date or time');
    const p = await this.price(labId, userId, dto);
    if (p.printedReport && dto.printedReportTermsAccepted !== true) {
      throw new BadRequestException('The patient must agree to pay the courier / postage charges for printed reports, or choose Go Green');
    }
    const lab = await this.prisma.lab.findUnique({ where: { id: labId }, select: { name: true } });
    const labName = lab?.name.trim() || 'Lab';
    const note = [`Booked by ${labName} (lab) with the patient's OTP — pay on collection`, dto.note?.trim()].filter(Boolean).join(' — ');

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await this.orders.createOrderInTx(tx, userId, {
        collectionType: dto.collectionType,
        addressId: dto.collectionType === 'HOME' ? dto.addressId : undefined,
        collectionCenterId: dto.collectionType === 'CENTER' ? dto.collectionCenterId : undefined,
        slotId: dto.slotId,
        scheduledDate: dto.scheduledDate,
        labId,
        couponId: null,
        subtotal: p.subtotal,
        discount: p.discount,
        collectionFee: p.collectionFee,
        collectionDistanceKm: p.collectionDistanceKm,
        printedReport: p.printedReport,
        printedReportTermsAcceptedAt: p.printedReport ? new Date().toISOString() : null,
        printingCharge: p.printingCharge,
        walletUsed: 0,
        total: p.total,
        lines: p.resolvedItems.map(({ cartItem, catalogueItem }) => ({
          itemType: cartItem.itemType,
          itemId: cartItem.itemId,
          familyMemberId: null,
          itemName: catalogueItem.name,
          mrp: catalogueItem.mrp,
          price: catalogueItem.price,
        })),
        paymentMethod: 'COD',
        requireCart: false,
        keepCart: true,
        note,
        changedBy: `lab:${labName}`,
      });
      if (dto.referredByPartnerId) {
        await attachReferrer(tx, { partnerId: dto.referredByPartnerId, labId, orderId: created.id, userId, orderCreatedAt: created.createdAt, recordedBy: 'LAB_BOOKING' });
      }
      return created;
    });
    // The usual confirmation to the patient (app, SMS, email) and the admin alert.
    await this.orders.announceNewOrder(order.id, 'COD');
    return { id: order.id, orderNumber: order.orderNumber, total: order.total, scheduledDate: order.scheduledDate };
  }
}
