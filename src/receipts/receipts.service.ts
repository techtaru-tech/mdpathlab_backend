import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, type PaymentReceipt, type ReceiptChannel } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { MailService } from '../mail/mail.service.js';
import { SmsService } from '../sms/sms.service.js';
import { COMPANY_LEGAL_NAME, COMPANY_NAME } from '../common/company.js';
import { buildReceipt, formatDate, MODE_LABEL, paymentsFromOrder, type ReceiptData, type ReceiptItemType } from './receipt-data.js';
import { renderReceiptPdf } from './receipt-pdf.js';
import { sendDocumentTemplate, toWhatsappNumber, uploadPdf, type WhatsappConfig } from './whatsapp-cloud.js';

const ORDER_INCLUDE = {
  user: { select: { name: true, phone: true, email: true } },
  items: { include: { familyMember: { select: { name: true } } } },
  address: true,
  collectionCenter: { select: { name: true, address: true } },
  slot: { select: { label: true } },
  coupon: { select: { code: true } },
  paymentReceipts: true,
} satisfies Prisma.OrderInclude;

type ReceiptSourceOrder = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

const DELIVERY_SELECT = { id: true, channel: true, to: true, status: true, error: true, sentBy: true, createdAt: true } satisfies Prisma.ReceiptDeliverySelect;

export type ReceiptDeliveryView = Prisma.ReceiptDeliveryGetPayload<{ select: typeof DELIVERY_SELECT }>;

/** A receipt as the lists show it (patient payment history, booking screens). */
const RECEIPT_SELECT = {
  id: true,
  receiptNumber: true,
  orderId: true,
  kind: true,
  mode: true,
  amount: true,
  reference: true,
  paidAt: true,
  order: { select: { orderNumber: true, status: true, paymentStatus: true, collectionType: true } },
} satisfies Prisma.PaymentReceiptSelect;

/** To collect at the centre / door, paid so far in parts, still due. */
export function dueOf(order: {
  paymentMethod: string;
  total: number;
  addOnTotal: number;
  collectedAmount: number | null;
  collectionPaymentMode: string | null;
  paymentReceipts?: { amount: number }[];
}) {
  const toCollect = order.paymentMethod === 'COD' ? order.total : order.addOnTotal;
  const paidInParts = (order.paymentReceipts ?? []).reduce((sum, r) => sum + r.amount, 0);
  const settled = order.collectedAmount !== null || order.collectionPaymentMode !== null;
  return { toCollect, paidInParts, due: settled ? 0 : Math.max(0, toCollect - paidInParts) };
}

const CHANNELS: ReceiptChannel[] = ['EMAIL', 'SMS', 'WHATSAPP'];

/**
 * Payment receipts. Every payment received on a booking (the wallet part, the online payment, cash / UPI collected
 * at home or at the centre) gets its own numbered receipt (PaymentReceipt), recorded the moment the money is received
 * and sent to the patient on each channel switched on in Admin → Settings → Receipts (email with the PDF attached,
 * SMS, WhatsApp with the PDF). The patient downloads them from the booking and their payment history; admin views,
 * prints, downloads and resends them from the booking screen.
 */
@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger('Receipts');

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    private readonly sms: SmsService,
  ) {}

  // ---------------------------------------------------------------- recording payments

  private loadOrder(orderId: string): Promise<ReceiptSourceOrder | null> {
    return this.prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
  }

  /**
   * Stores a receipt for each payment on the booking that has none yet, and returns the new ones. Idempotent: a
   * booking has at most one receipt per kind of payment (unique orderId + kind), so two triggers for the same payment
   * (the app's verify call and the payment webhook) store — and send — it once.
   * `live`: called as the payment is received, so an online payment is dated now; otherwise the booking time.
   */
  async recordPayments(orderId: string, live: boolean): Promise<PaymentReceipt[]> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { paymentReceipts: { select: { kind: true } } } });
    if (!order) return [];
    const have = new Set(order.paymentReceipts.map((r) => r.kind));
    // A booking paid in parts already has a receipt for every part: no separate COLLECTION receipt for the whole.
    const missing = paymentsFromOrder(order, live ? new Date() : order.createdAt).filter(
      (p) => !have.has(p.kind) && !(p.kind === 'COLLECTION' && have.has('PART')),
    );
    const created: PaymentReceipt[] = [];
    for (const p of missing) {
      let reference = p.reference;
      if (p.kind === 'COLLECTION' && p.mode === 'UPI') {
        const qr = await this.prisma.collectionUpiQr.findFirst({ where: { orderId, status: 'PAID' }, select: { razorpayPaymentId: true } });
        reference = qr?.razorpayPaymentId ?? null;
      }
      try {
        created.push(
          await this.prisma.paymentReceipt.create({
            data: { orderId, userId: order.userId, kind: p.kind, mode: p.mode, amount: p.amount, reference, paidAt: p.paidAt },
          }),
        );
      } catch (err) {
        // Another call stored this payment's receipt first.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      }
    }
    return created;
  }

  /**
   * Called wherever a booking's money is received (booking placed, online payment, cash / UPI at the door, UPI QR,
   * payment recorded by admin at the centre). Stores the receipt and sends it on the channels switched on.
   * Never throws: a receipt problem must never break a payment. Fire-and-forget at the call sites.
   */
  async onPaymentReceived(orderId: string): Promise<void> {
    try {
      const created = await this.recordPayments(orderId, true);
      await this.sendNew(created);
    } catch (err) {
      this.logger.error(`Receipt for order ${orderId} failed unexpectedly: ${(err as Error).message}`);
    }
  }

  /** Sends new receipts on the channels switched on in settings. */
  private async sendNew(created: PaymentReceipt[]): Promise<void> {
    try {
      if (!created.length) return;
      const s = await this.settings.getOrCreate();
      const on: ReceiptChannel[] = [
        ...(s.emailReceiptEnabled ? (['EMAIL'] as const) : []),
        ...(s.smsReceiptEnabled ? (['SMS'] as const) : []),
        ...(s.whatsappReceiptEnabled ? (['WHATSAPP'] as const) : []),
      ];
      for (const receipt of created) {
        for (const channel of on) await this.deliver(receipt.id, channel, 'SYSTEM');
      }
    } catch (err) {
      this.logger.error(`Sending receipts failed unexpectedly: ${(err as Error).message}`);
    }
  }

  // ---------------------------------------------------------------- the PDF

  /** The tests inside each package line, for the receipt's "Includes:" line. */
  private async packageContents(packageIds: string[]): Promise<Map<string, string[]>> {
    if (!packageIds.length) return new Map();
    const packages = await this.prisma.package.findMany({
      where: { id: { in: packageIds } },
      select: { id: true, items: { select: { profile: { select: { name: true } }, parameter: { select: { name: true } } } } },
    });
    return new Map(packages.map((p) => [p.id, p.items.map((i) => i.profile?.name ?? i.parameter?.name).filter((n): n is string => Boolean(n))]));
  }

  async buildData(order: ReceiptSourceOrder, receipt: PaymentReceipt): Promise<ReceiptData> {
    const contents = await this.packageContents([...new Set(order.items.filter((i) => i.itemType === 'PACKAGE').map((i) => i.itemId))]);
    const a = order.address;
    const place =
      order.collectionType === 'HOME' && a
        ? [a.houseNo, a.line1, a.line2, a.landmark, a.city].filter(Boolean).join(', ') + (a.pincode ? ` - ${a.pincode}` : '')
        : order.collectionCenter
          ? `${order.collectionCenter.name}, ${order.collectionCenter.address}`
          : null;
    return buildReceipt(
      {
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        collectionType: order.collectionType,
        createdAt: order.createdAt,
        scheduledDate: order.scheduledDate,
        subtotal: order.subtotal,
        discount: order.discount,
        collectionFee: order.collectionFee,
        printingCharge: order.printingCharge,
        walletAmountUsed: order.walletAmountUsed,
        total: order.total,
        addOnTotal: order.addOnTotal,
        razorpayPaymentId: order.razorpayPaymentId,
        collectedAmount: order.collectedAmount,
        collectionPaymentMode: order.collectionPaymentMode,
        collectedAt: order.collectedAt,
        refundedPaise: order.refundedPaise,
        couponCode: order.coupon?.code ?? null,
        slotLabel: order.slot?.label ?? null,
        collectionPlace: place,
        account: { name: order.user.name, phone: order.user.phone, email: order.user.email },
        items: order.items.map((i) => ({
          itemType: i.itemType as ReceiptItemType,
          itemName: i.itemName,
          mrp: i.mrp,
          price: i.price,
          patientName: i.familyMember?.name ?? null,
          addedAtCollection: Boolean(i.addOnId),
          includes: i.itemType === 'PACKAGE' ? (contents.get(i.itemId) ?? []) : [],
        })),
      },
      receipt,
      order.paymentReceipts,
    );
  }

  private async render(receiptId: string, userId?: string) {
    const receipt = await this.prisma.paymentReceipt.findUnique({ where: { id: receiptId } });
    // A patient only ever sees their own receipts (404 otherwise, like every patient lookup).
    if (!receipt || (userId !== undefined && receipt.userId !== userId)) throw new NotFoundException('Receipt not found');
    const order = await this.loadOrder(receipt.orderId);
    if (!order) throw new NotFoundException('Receipt not found');
    const [data, site] = await Promise.all([this.buildData(order, receipt), this.settings.getOrCreate()]);
    const pdf = await renderReceiptPdf(data, { name: COMPANY_NAME, legalName: COMPANY_LEGAL_NAME, address: site.address, phone: site.phone, email: site.email });
    return { pdf, data, receipt, order, fileName: `MDPathLab-Receipt-${receipt.receiptNumber}.pdf` };
  }

  /** GET /receipts/:id/pdf (patient) */
  pdfForPatient(userId: string, receiptId: string) {
    return this.render(receiptId, userId);
  }

  /** GET /admin/receipts/:id/pdf */
  pdfForAdmin(receiptId: string) {
    return this.render(receiptId);
  }

  /** GET /orders/:id/receipt (patient): the booking's latest receipt. */
  async latestPdfForPatient(userId: string, orderId: string) {
    const receipts = await this.listForOrder(orderId, userId);
    const latest = receipts[receipts.length - 1];
    if (!latest) throw new BadRequestException('The receipt is available once a payment for this booking is received');
    return this.render(latest.id, userId);
  }

  // ---------------------------------------------------------------- lists

  /** The booking's receipts, oldest first. `userId`: the patient's own booking only. */
  async listForOrder(orderId: string, userId?: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { userId: true } });
    if (!order || (userId !== undefined && order.userId !== userId)) throw new NotFoundException('Order not found');
    // Safety net: a payment whose receipt wasn't stored (e.g. the server stopped right after the payment) gets one now.
    await this.recordPayments(orderId, false);
    return this.prisma.paymentReceipt.findMany({ where: { orderId }, orderBy: [{ paidAt: 'asc' }, { receiptNumber: 'asc' }], select: RECEIPT_SELECT });
  }

  /** Admin booking screen: the receipts with where each was sent. */
  async listForOrderAdmin(orderId: string) {
    const receipts = await this.listForOrder(orderId);
    const deliveries = await this.prisma.receiptDelivery.findMany({
      where: { receiptId: { in: receipts.map((r) => r.id) } },
      orderBy: { createdAt: 'desc' },
      select: { ...DELIVERY_SELECT, receiptId: true },
    });
    return receipts.map((r) => ({ ...r, deliveries: deliveries.filter((d) => d.receiptId === r.id).map(({ receiptId: _r, ...d }) => d) }));
  }

  /** The patient's payment history: every payment on every booking, newest first. */
  /** `labId` given = only payments on that lab's bookings (lab portal). */
  async listForUser(userId: string, page = 1, limit = 20, labId?: string) {
    const where = { userId, ...(labId ? { order: { labId } } : {}) };
    const [items, total, sum] = await Promise.all([
      this.prisma.paymentReceipt.findMany({ where, orderBy: [{ paidAt: 'desc' }, { receiptNumber: 'desc' }], skip: (page - 1) * limit, take: limit, select: RECEIPT_SELECT }),
      this.prisma.paymentReceipt.count({ where }),
      this.prisma.paymentReceipt.aggregate({ where, _sum: { amount: true } }),
    ]);
    return { items, total, page, limit, totalPaid: sum._sum.amount ?? 0 };
  }

  // ---------------------------------------------------------------- sending

  private async whatsappConfig(): Promise<WhatsappConfig | null> {
    const s = await this.settings.getOrCreate();
    return s.whatsappPhoneNumberId && s.whatsappAccessToken && s.whatsappReceiptTemplate
      ? { phoneNumberId: s.whatsappPhoneNumberId, accessToken: s.whatsappAccessToken, template: s.whatsappReceiptTemplate, language: s.whatsappTemplateLanguage || 'en' }
      : null;
  }

  /** Admin → booking → resend a receipt on one channel (whatever the automatic-sending switches say). */
  async resend(receiptId: string, channel: ReceiptChannel, adminEmail: string): Promise<ReceiptDeliveryView> {
    if (!CHANNELS.includes(channel)) throw new BadRequestException('Unknown channel');
    const exists = await this.prisma.paymentReceipt.findUnique({ where: { id: receiptId }, select: { id: true } });
    if (!exists) throw new NotFoundException('Receipt not found');
    return this.deliver(receiptId, channel, adminEmail);
  }

  /** Sends one receipt on one channel and records the attempt (shown on the admin booking screen). Never throws. */
  private async deliver(receiptId: string, channel: ReceiptChannel, sentBy: string): Promise<ReceiptDeliveryView> {
    const record = (to: string, status: 'SENT' | 'FAILED' | 'SKIPPED', extra: { error?: string; messageId?: string } = {}) =>
      this.prisma.receiptDelivery.create({
        data: { receiptId, channel, to, status, sentBy, error: extra.error?.slice(0, 500) ?? null, messageId: extra.messageId ?? null },
        select: DELIVERY_SELECT,
      });
    let to = '';
    try {
      const { pdf, data, receipt, order, fileName } = await this.render(receiptId);
      const phone = order.user.phone;

      if (channel === 'EMAIL') {
        const r = await this.mail.sendPaymentReceipt(
          order.userId,
          {
            orderId: order.id,
            orderNumber: order.orderNumber,
            receiptNumber: receipt.receiptNumber,
            paidOn: formatDate(receipt.paidAt),
            mode: MODE_LABEL[receipt.mode],
            amount: receipt.amount,
            reference: receipt.reference,
          },
          { filename: fileName, content: pdf },
        );
        return await record(r.to ?? order.user.email ?? '—', r.status, r.error ? { error: r.error } : {});
      }

      if (channel === 'SMS') {
        to = phone;
        await this.sms.sendPaymentReceipt(phone, { amount: receipt.amount, orderNumber: order.orderNumber, receiptNumber: receipt.receiptNumber });
        return await record(to, 'SENT');
      }

      to = toWhatsappNumber(phone) ?? phone;
      const config = await this.whatsappConfig();
      if (!config) return await record(to, 'FAILED', { error: 'WhatsApp is not set up — add the phone number ID and access token in Settings → Receipts' });
      if (!toWhatsappNumber(phone)) return await record(to, 'FAILED', { error: `Not a valid mobile number for WhatsApp: ${phone}` });
      const mediaId = await uploadPdf(config, pdf, fileName);
      const name = (data.account.name ?? '').trim() || 'Customer';
      const messageId = await sendDocumentTemplate(config, to, { id: mediaId, fileName }, [name, order.orderNumber, `₹${receipt.amount.toLocaleString('en-IN')}`]);
      return await record(to, 'SENT', { messageId });
    } catch (err) {
      const error = (err as Error).message || `${channel} send failed`;
      this.logger.warn(`Receipt ${receiptId} on ${channel} not sent: ${error}`);
      return record(to || '—', 'FAILED', { error });
    }
  }

  // ---------------------------------------------------------------- payment taken by the lab

  /** What the centre has to collect on a booking: the full bill of a pay-at-collection booking, or what was added at
   * the door on a prepaid one; how much of it has been paid in parts; and what is still due. */
  async collectionDue(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { paymentMethod: true, total: true, addOnTotal: true, collectedAmount: true, collectionPaymentMode: true, paymentReceipts: { where: { kind: 'PART' }, select: { amount: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    return dueOf(order);
  }

  /**
   * Admin / lab records money taken at the centre (or a pay-at-collection booking settled outside the phlebotomist
   * app). `amount` left out = everything still due, as before. A smaller amount is a part payment (e.g. half now, half
   * when the report is ready) — centre visits only, since the phlebotomist app collects home visits in one go. Each
   * part gets its own receipt; the last part (the rest of the bill) marks the booking paid.
   */
  async recordCollection(orderId: string, mode: 'CASH' | 'UPI', adminEmail: string, recordedBy: 'admin' | 'lab' = 'admin', amount?: number) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { paymentReceipts: { where: { kind: 'PART' }, select: { amount: true } } } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === 'CANCELLED') throw new BadRequestException('This booking is cancelled');
    if (order.status === 'PENDING_PAYMENT') throw new BadRequestException('This booking is still waiting for its online payment');
    if (order.collectedAmount !== null || order.collectionPaymentMode !== null) throw new BadRequestException('Payment has already been recorded for this booking');
    const { toCollect, paidInParts, due } = dueOf(order);
    if (due <= 0) throw new BadRequestException('Nothing is due on this booking');
    const pay = amount ?? due;
    if (!Number.isInteger(pay) || pay < 1) throw new BadRequestException('Enter an amount of at least ₹1');
    if (pay > due) throw new BadRequestException(`Only ₹${due} is due on this booking`);
    const where = order.collectionType === 'HOME' ? 'at home collection' : 'at the centre';
    const how = mode === 'CASH' ? 'cash' : 'UPI';

    // The whole bill in one go, as before: one COLLECTION receipt.
    if (paidInParts === 0 && pay === due) {
      const now = new Date();
      const updated = await this.prisma.order.updateMany({
        where: { id: orderId, collectedAmount: null, collectionPaymentMode: null, status: { notIn: ['CANCELLED', 'PENDING_PAYMENT'] } },
        data: { collectedAmount: pay, collectionPaymentMode: mode, collectedAt: now, paymentStatus: 'PAID' },
      });
      if (updated.count !== 1) throw new BadRequestException('Payment has already been recorded for this booking');
      await this.prisma.orderStatusLog.create({
        data: { orderId, status: order.status, note: `₹${pay} received ${where} (${how}) — recorded by ${recordedBy}`, changedBy: adminEmail },
      });
      await this.onPaymentReceived(orderId);
      return { amount: pay, mode, collectedAt: now, paidSoFar: pay, due: 0 };
    }

    if (order.collectionType === 'HOME') throw new BadRequestException('Part payments are only for centre visits');

    // A part. The row lock keeps two people recording at once from taking more than is due.
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const fresh = await tx.order.findUnique({
        where: { id: orderId },
        select: { status: true, collectedAmount: true, collectionPaymentMode: true, paymentReceipts: { where: { kind: 'PART' }, select: { amount: true } } },
      });
      if (!fresh || fresh.status === 'CANCELLED' || fresh.collectedAmount !== null || fresh.collectionPaymentMode !== null) {
        throw new BadRequestException('Payment has already been recorded for this booking');
      }
      const paid = fresh.paymentReceipts.reduce((sum, r) => sum + r.amount, 0);
      const left = toCollect - paid;
      if (pay > left) throw new BadRequestException(`Only ₹${left} is due on this booking`);
      const now = new Date();
      const receipt = await tx.paymentReceipt.create({ data: { orderId, userId: order.userId, kind: 'PART', mode, amount: pay, paidAt: now } });
      const final = pay === left;
      if (final) {
        // Fully paid: the booking reads like one paid at collection (mode = the last part's).
        await tx.order.update({ where: { id: orderId }, data: { collectedAmount: toCollect, collectionPaymentMode: mode, collectedAt: now, paymentStatus: 'PAID' } });
      }
      const rest = left - pay;
      await tx.orderStatusLog.create({
        data: {
          orderId,
          status: order.status,
          note: `₹${pay} part payment received ${where} (${how}) — ${final ? 'fully paid' : `₹${rest} still due`} — recorded by ${recordedBy}`,
          changedBy: adminEmail,
        },
      });
      return { receipt, now, paidSoFar: paid + pay, due: rest };
    });
    await this.sendNew([result.receipt]);
    return { amount: pay, mode, collectedAt: result.now, paidSoFar: result.paidSoFar, due: result.due };
  }
}
