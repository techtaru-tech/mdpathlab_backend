import { readFile } from 'fs/promises';
import { join, resolve, sep } from 'path';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt';
import nodemailer, { type Transporter } from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  bookingConfirmedEmail,
  homeVisitAssignedEmail,
  homeVisitUpdateEmail,
  addOnConfirmedEmail,
  addOnRequestedEmail,
  homeVisitTestsAddedEmail,
  orderCancelledEmail,
  paymentReceiptEmail,
  phlebotomistAssignedEmail,
  pincodeAvailableEmail,
  prescriptionQuestionEmail,
  reportReadyEmail,
  setEmailLogoUrl,
  testEmail,
  welcomeEmail,
  type RenderedEmail,
} from './mail-templates.js';

const MAX_ATTEMPTS = 3;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Attachment = { filename: string; content: Buffer };
type SendOptions = { userId?: string | null; to: string; template: string; email: RenderedEmail; orderId?: string; unsubscribeUrl?: string; attachments?: Attachment[] };

// Brevo's transactional API caps a message at about 4 MB, and base64 adds a third — anything bigger is not attached.
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;

/**
 * Outgoing transactional email over SMTP (Plesk mail server). Same convention as
 * NotificationsService: it never throws into the caller — a failed email must not fail the booking
 * or report release that triggered it. Every attempt (sent, failed, or deliberately skipped) is
 * written to EmailLog so admin can see what happened. Disabled until SMTP_* is configured.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {
    // Every email shows the logo from the public site (small 128px copy, ~30 KB).
    setEmailLogoUrl(`${this.appUrl}/email-logo.png`);
  }

  /** HTTPS email API (Brevo). Preferred when set: works where outbound SMTP ports are blocked. */
  private useBrevo(): boolean {
    return Boolean(this.config.get('BREVO_API_KEY'));
  }

  isConfigured(): boolean {
    return this.useBrevo() || Boolean(this.config.get('SMTP_HOST') && this.config.get('SMTP_USER') && this.config.get('SMTP_PASSWORD'));
  }

  get appUrl(): string {
    return (this.config.get<string>('APP_PUBLIC_URL') ?? 'http://localhost:8080').replace(/\/+$/, '');
  }

  private get apiUrl(): string {
    return (this.config.get<string>('PUBLIC_API_URL') ?? `${this.appUrl}/api`).replace(/\/+$/, '');
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      const port = Number(this.config.get('SMTP_PORT', 465));
      const smtpHost = this.config.get<string>('SMTP_HOST')!;
      // Optional: connect somewhere else than SMTP_HOST (e.g. a local forwarder on 127.0.0.1 when the
      // hosting firewall blocks outbound SMTP ports). TLS is still verified against SMTP_HOST, so the
      // real mail server certificate must match — the forwarder only moves bytes.
      const connectHost = this.config.get<string>('SMTP_CONNECT_HOST') || smtpHost;
      const connectPort = Number(this.config.get('SMTP_CONNECT_PORT') || port);
      this.transporter = nodemailer.createTransport({
        host: connectHost,
        port: connectPort,
        // 465 = implicit TLS, 587 = STARTTLS. The server certificate is always verified (no
        // rejectUnauthorized: false) — an expired/mismatched cert should fail loudly in the log.
        secure: port === 465,
        tls: { servername: smtpHost },
        auth: { user: this.config.get<string>('SMTP_USER'), pass: this.config.get<string>('SMTP_PASSWORD') },
        connectionTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
    return this.transporter;
  }

  private fromEmail(): string {
    return this.config.get<string>('SMTP_FROM_EMAIL') || this.config.get<string>('SMTP_USER')!;
  }

  private fromName(): string {
    return this.config.get<string>('SMTP_FROM_NAME') || 'MD Path Labs';
  }

  private fromAddress(): string {
    return `"${this.fromName().replace(/"/g, '')}" <${this.fromEmail()}>`;
  }

  /** One message through Brevo's HTTPS API. Throws with the provider's own error text on failure. */
  private async sendViaBrevo(opts: SendOptions): Promise<string | undefined> {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': this.config.get<string>('BREVO_API_KEY')!, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: this.fromName(), email: this.fromEmail() },
        to: [{ email: opts.to }],
        subject: opts.email.subject,
        htmlContent: opts.email.html,
        textContent: opts.email.text,
        ...(opts.attachments?.length ? { attachment: opts.attachments.map((a) => ({ name: a.filename, content: a.content.toString('base64') })) } : {}),
        ...(opts.unsubscribeUrl ? { headers: { 'List-Unsubscribe': '<' + opts.unsubscribeUrl + '>' } } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string; code?: string };
    if (!res.ok) throw new Error(`Brevo ${res.status}: ${body.message ?? body.code ?? 'request failed'}`);
    return body.messageId;
  }

  /** One-click unsubscribe link carried in every email — a signed token, so no login is needed. */
  unsubscribeUrl(userId: string): string {
    const token = this.jwt.sign({ sub: userId, purpose: 'email-unsubscribe' }, { expiresIn: 60 * 60 * 24 * 365 });
    return `${this.apiUrl}/mail/unsubscribe?token=${encodeURIComponent(token)}`;
  }

  async unsubscribe(token: string): Promise<boolean> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; purpose: string }>(token);
      if (payload.purpose !== 'email-unsubscribe') return false;
      await this.prisma.user.update({ where: { id: payload.sub }, data: { emailNotifications: false } });
      return true;
    } catch {
      return false;
    }
  }

  private async log(opts: SendOptions, status: 'SENT' | 'FAILED' | 'SKIPPED', extra: { error?: string; messageId?: string; attempts?: number } = {}) {
    await this.prisma.emailLog
      .create({
        data: {
          userId: opts.userId ?? null,
          toEmail: opts.to,
          template: opts.template,
          subject: opts.email.subject,
          status,
          error: extra.error?.slice(0, 500) ?? null,
          messageId: extra.messageId ?? null,
          orderId: opts.orderId ?? null,
          attempts: extra.attempts ?? 1,
        },
      })
      .catch((err) => this.logger.error(`Could not write email log: ${(err as Error).message}`));
  }

  private async deliver(opts: SendOptions): Promise<'SENT' | 'FAILED' | 'SKIPPED'> {
    if (!this.isConfigured()) {
      await this.log(opts, 'SKIPPED', { error: 'Email is not configured (no BREVO_API_KEY or SMTP settings)' });
      return 'SKIPPED';
    }
    let lastError = '';
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const messageId = this.useBrevo()
          ? await this.sendViaBrevo(opts)
          : (
              await this.getTransporter().sendMail({
                from: this.fromAddress(),
                to: opts.to,
                subject: opts.email.subject,
                html: opts.email.html,
                text: opts.email.text,
                ...(opts.attachments?.length ? { attachments: opts.attachments } : {}),
                ...(opts.unsubscribeUrl ? { list: { unsubscribe: opts.unsubscribeUrl } } : {}),
              })
            ).messageId;
        await this.log(opts, 'SENT', { messageId, attempts: attempt });
        return 'SENT';
      } catch (err) {
        lastError = (err as Error).message;
        this.logger.warn(`Email "${opts.template}" attempt ${attempt}/${MAX_ATTEMPTS} failed: ${lastError}`);
        if (attempt < MAX_ATTEMPTS) await sleep(attempt * 1500);
      }
    }
    await this.log(opts, 'FAILED', { error: lastError, attempts: MAX_ATTEMPTS });
    return 'FAILED';
  }

  /** Sends to a user if they have an email and haven't opted out. Never throws. */
  private async sendToUser(
    userId: string,
    template: string,
    build: (ctx: { name: string | null; appUrl: string; unsubscribeUrl: string; contact?: string }) => RenderedEmail,
    orderId?: string,
    once = false,
    attachments?: Attachment[],
  ) {
    try {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true, emailNotifications: true } });
      if (!user?.email) return;
      // "once" templates (welcome, receipt, cancellation) must never repeat, even if the triggering
      // event fires twice (e.g. a payment webhook retried) — an earlier SENT row is the guard.
      if (once) {
        const already = await this.prisma.emailLog.findFirst({ where: { userId, template, orderId: orderId ?? null, status: 'SENT' }, select: { id: true } });
        if (already) return;
      }
      const unsubscribeUrl = this.unsubscribeUrl(userId);
      const email = build({ name: user.name, appUrl: this.appUrl, unsubscribeUrl, contact: await this.contactLine() });
      if (!user.emailNotifications) {
        await this.log({ userId, to: user.email, template, email, orderId }, 'SKIPPED', { error: 'User turned email notifications off' });
        return;
      }
      await this.deliver({ userId, to: user.email, template, email, orderId, unsubscribeUrl, attachments });
    } catch (err) {
      this.logger.error(`Email "${template}" for user ${userId} failed unexpectedly: ${(err as Error).message}`);
    }
  }

  private contactCache: { value: string | undefined; at: number } | null = null;

  /** "MD Path Labs · address · phone" from Settings, cached for 10 minutes — shown in every email footer. */
  private async contactLine(): Promise<string | undefined> {
    if (this.contactCache && Date.now() - this.contactCache.at < 10 * 60_000) return this.contactCache.value;
    let value: string | undefined;
    try {
      const s = await this.prisma.siteSetting.findFirst({ select: { address: true, phone: true } });
      const parts = ['MD Path Labs', s?.address, s?.phone].filter((x): x is string => Boolean(x && x.trim()));
      value = parts.length > 1 ? parts.join(' · ') : undefined;
    } catch {
      value = undefined;
    }
    this.contactCache = { value, at: Date.now() };
    return value;
  }

  // ---------- Events ----------

  bookingConfirmed(userId: string, d: { orderNumber: string; orderId: string; items: string[]; total: number; collection: string; when: string; payment: string }) {
    return this.sendToUser(userId, 'booking-confirmed', (ctx) => bookingConfirmedEmail({ ...ctx, ...d }), d.orderId);
  }

  /** Booking-confirmed email built from the stored order, so every confirmation path sends the same thing. */
  async bookingConfirmedForOrder(orderId: string) {
    try {
      const o = await this.prisma.order.findUnique({ where: { id: orderId }, include: { items: true, slot: true } });
      if (!o) return;
      const day = o.scheduledDate?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
      await this.bookingConfirmed(o.userId, {
        orderNumber: o.orderNumber,
        orderId: o.id,
        items: o.items.map((i) => i.itemName),
        total: o.total,
        collection: o.collectionType === 'HOME' ? 'Home sample collection' : 'Visit to a collection centre',
        when: day ? (o.slot ? `${day}, ${o.slot.label}` : day) : 'To be scheduled',
        payment: o.paymentStatus === 'PAID' ? 'Paid' : o.paymentMethod === 'COD' ? 'Pay on collection' : 'Payment pending',
      });
    } catch (err) {
      this.logger.error(`Booking email for order ${orderId} failed unexpectedly: ${(err as Error).message}`);
    }
  }

  /**
   * Report-ready email. When the released report's PDF can be read, it is attached locked with a password —
   * the last 4 digits of the patient's registered mobile number (the email says so, never the digits). If the
   * file is missing, too big for email, or the patient has no usable number, the email falls back to the
   * link-only version, so a problem with the attachment never stops the patient hearing about their report.
   */
  prescriptionQuestion(userId: string, d: { prescriptionId: string; labName: string; question: string }) {
    return this.sendToUser(userId, 'prescription-question', (ctx) => prescriptionQuestionEmail({ ...ctx, ...d }));
  }

  async reportReady(userId: string, d: { orderNumber: string; orderId: string; reportId?: string; reportTitle?: string }) {
    const attachment = d.reportId ? await this.lockedReportPdf(userId, d.reportId, d.orderNumber, d.reportTitle) : null;
    return this.sendToUser(
      userId,
      'report-ready',
      (ctx) =>
        reportReadyEmail({ ...ctx, orderNumber: d.orderNumber, orderId: d.orderId, attached: Boolean(attachment), ...(d.reportTitle ? { reportTitle: d.reportTitle } : {}) }),
      d.orderId,
      false,
      attachment ? [attachment] : undefined,
    );
  }

  private async lockedReportPdf(userId: string, reportId: string, orderNumber: string, reportTitle?: string): Promise<Attachment | null> {
    try {
      const [user, report] = await Promise.all([
        this.prisma.user.findUnique({ where: { id: userId }, select: { phone: true } }),
        this.prisma.report.findUnique({ where: { id: reportId }, select: { fileUrl: true, order: { select: { userId: true } } } }),
      ]);
      const password = (user?.phone ?? '').replace(/\D/g, '').slice(-4);
      if (!report?.fileUrl || report.order.userId !== userId || password.length !== 4) return null;

      // Only ever read from inside the uploads folder.
      const uploads = resolve(join(process.cwd(), 'uploads'));
      const file = resolve(join(process.cwd(), report.fileUrl));
      if (!file.startsWith(uploads + sep)) return null;

      const locked = Buffer.from(await encryptPDF(new Uint8Array(await readFile(file)), password));
      if (locked.length > MAX_ATTACHMENT_BYTES) {
        this.logger.warn(`Report ${reportId} is ${locked.length} bytes — too large to attach, sending the link only`);
        return null;
      }
      // A named report keeps its name in the file, e.g. "MDPathLabs-Vitamin-D-report-MDP-123.pdf".
      const named = reportTitle ? `-${reportTitle.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}` : '-Report';
      return { filename: `MDPathLabs${named || '-Report'}-${orderNumber}.pdf`, content: locked };
    } catch (err) {
      this.logger.warn(`Could not attach report ${reportId} (sending the link only): ${(err as Error).message}`);
      return null;
    }
  }

  homeVisitAssigned(userId: string, d: { phlebotomist: string; date: string; window: string }) {
    return this.sendToUser(userId, 'home-visit-assigned', (ctx) => homeVisitAssignedEmail({ ...ctx, ...d }));
  }

  /** Home visit booked / cancelled / missed. `template` names the email in the email log. */
  homeVisitUpdate(userId: string, template: string, d: { subject: string; heading: string; lines: string[]; rows: [string, string][] }) {
    return this.sendToUser(userId, template, (ctx) => homeVisitUpdateEmail({ ...ctx, ...d }));
  }

  addOnRequested(userId: string, d: { orderNumber: string; orderId: string; items: string[]; amount: number; phlebotomist: string }) {
    return this.sendToUser(userId, 'add-on-requested', (ctx) => addOnRequestedEmail({ ...ctx, ...d }), d.orderId);
  }

  addOnConfirmed(userId: string, d: { orderNumber: string; orderId: string; items: string[]; amount: number; total: number }) {
    return this.sendToUser(userId, 'add-on-confirmed', (ctx) => addOnConfirmedEmail({ ...ctx, ...d }), d.orderId);
  }

  homeVisitTestsAdded(userId: string, d: { orderNumber: string; orderId: string; items: string[]; total: number }) {
    return this.sendToUser(userId, 'home-visit-tests-added', (ctx) => homeVisitTestsAddedEmail({ ...ctx, ...d }), d.orderId);
  }

  /** Sent once, when an account first gets a name + email. Mentions the wallet bonus only if one was credited. */
  async welcome(userId: string) {
    try {
      const bonus = await this.prisma.walletTransaction.aggregate({ where: { userId, type: 'CREDIT', reason: 'Welcome bonus' }, _sum: { amount: true } });
      await this.sendToUser(userId, 'welcome', (ctx) => welcomeEmail({ ...ctx, bonus: bonus._sum.amount ?? 0 }), undefined, true);
    } catch (err) {
      this.logger.error(`Welcome email for user ${userId} failed unexpectedly: ${(err as Error).message}`);
    }
  }

  /**
   * One payment receipt, with its PDF attached (ReceiptsService decides when). Reports the outcome for the receipt's
   * delivery history; never throws. A patient who turned emails off is skipped, as with every email.
   */
  async sendPaymentReceipt(
    userId: string,
    d: { orderId: string; orderNumber: string; receiptNumber: string; paidOn: string; mode: string; amount: number; reference: string | null },
    pdf: Attachment,
  ): Promise<{ status: 'SENT' | 'FAILED' | 'SKIPPED'; to: string | null; error?: string }> {
    try {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true, emailNotifications: true } });
      if (!user?.email) return { status: 'SKIPPED', to: null, error: 'No email address on this account' };
      const unsubscribeUrl = this.unsubscribeUrl(userId);
      const email = paymentReceiptEmail({ name: user.name, appUrl: this.appUrl, unsubscribeUrl, contact: await this.contactLine(), ...d });
      const opts = { userId, to: user.email, template: 'payment-receipt', email, orderId: d.orderId, unsubscribeUrl, attachments: [pdf] };
      if (!user.emailNotifications) {
        await this.log(opts, 'SKIPPED', { error: 'User turned email notifications off' });
        return { status: 'SKIPPED', to: user.email, error: 'The patient turned email notifications off' };
      }
      const status = await this.deliver(opts);
      const error = status === 'SKIPPED' ? 'Email is not configured on the server' : status === 'FAILED' ? 'The email could not be delivered (see Email logs)' : undefined;
      return { status, to: user.email, ...(error ? { error } : {}) };
    } catch (err) {
      this.logger.error(`Receipt email ${d.receiptNumber} failed unexpectedly: ${(err as Error).message}`);
      return { status: 'FAILED', to: null, error: (err as Error).message };
    }
  }

  /** `walletRefunded` only when money was really returned to the wallet — never promised otherwise. */
  async orderCancelledForOrder(orderId: string, opts: { reason?: string | null; walletRefunded?: number } = {}) {
    try {
      const o = await this.prisma.order.findUnique({ where: { id: orderId } });
      if (!o) return;
      await this.sendToUser(
        o.userId,
        'order-cancelled',
        (ctx) =>
          orderCancelledEmail({
            ...ctx,
            orderNumber: o.orderNumber,
            orderId: o.id,
            reason: opts.reason ?? null,
            walletRefunded: opts.walletRefunded ?? 0,
            wasPaid: o.paymentStatus === 'PAID',
          }),
        o.id,
        true,
      );
    } catch (err) {
      this.logger.error(`Cancellation email for order ${orderId} failed unexpectedly: ${(err as Error).message}`);
    }
  }

  async phlebotomistAssignedForOrder(orderId: string) {
    try {
      const o = await this.prisma.order.findUnique({
        where: { id: orderId },
        include: { slot: true, phlebotomist: { include: { user: { select: { name: true } } } } },
      });
      if (!o?.phlebotomist) return;
      const day = o.scheduledDate?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
      await this.sendToUser(
        o.userId,
        'phlebotomist-assigned',
        (ctx) =>
          phlebotomistAssignedEmail({
            ...ctx,
            orderNumber: o.orderNumber,
            orderId: o.id,
            phlebotomist: o.phlebotomist!.user.name ?? 'Your phlebotomist',
            when: day ? (o.slot ? `${day}, ${o.slot.label}` : day) : 'To be confirmed',
          }),
        o.id,
      );
    } catch (err) {
      this.logger.error(`Assignment email for order ${orderId} failed unexpectedly: ${(err as Error).message}`);
    }
  }

  pincodeAvailable(userId: string, pincode: string) {
    return this.sendToUser(userId, 'pincode-available', (ctx) => pincodeAvailableEmail({ ...ctx, pincode }));
  }

  /** Admin "send test email" — bypasses the user opt-out, reports the real result. */
  async sendTest(to: string): Promise<{ status: 'SENT' | 'FAILED' | 'SKIPPED'; error?: string }> {
    const email = testEmail({ appUrl: this.appUrl });
    const status = await this.deliver({ to, template: 'test', email });
    if (status === 'SENT') return { status };
    const last = await this.prisma.emailLog.findFirst({ where: { toEmail: to, template: 'test' }, orderBy: { createdAt: 'desc' } });
    return { status, error: last?.error ?? undefined };
  }

  /**
   * Email to a doctor/clinic partner — not a patient account, so there is no user, opt-out flag or unsubscribe
   * link; the attempt is logged in EmailLog with userId null. Never throws, like every other send here.
   */
  async sendToPartner(to: string, template: string, build: (ctx: { appUrl: string; contact?: string }) => RenderedEmail): Promise<void> {
    try {
      const email = build({ appUrl: this.appUrl, contact: await this.contactLine() });
      await this.deliver({ userId: null, to, template, email });
    } catch (err) {
      this.logger.error(`Email "${template}" to a partner failed unexpectedly: ${(err as Error).message}`);
    }
  }
}
