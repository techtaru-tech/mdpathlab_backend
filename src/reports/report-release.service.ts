import { unlink } from 'fs/promises';
import { join } from 'path';
import { BadRequestException, Injectable, Logger, Module, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { MailModule } from '../mail/mail.module.js';
import { MailService } from '../mail/mail.service.js';
import { SmsModule } from '../sms/sms.module.js';
import { SmsService } from '../sms/sms.service.js';

/**
 * Releasing a report to the patient: the report becomes APPROVED, the booking REPORT_READY (with a status log), and
 * the patient is told — app/website notification, email (with the PDF when possible) and SMS. Used by admin's
 * "Approve & release" and by a lab's upload, which releases straight away. A booking that already had a released
 * report is told an updated report is available instead.
 */
@Injectable()
export class ReportReleaseService {
  private readonly logger = new Logger(ReportReleaseService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly sms: SmsService,
  ) {}

  async release(reportId: string, releasedBy: 'ADMIN' | 'LAB') {
    const report = await this.prisma.report.findUnique({ where: { id: reportId } });
    if (!report) throw new NotFoundException('Report not found');
    const order = await this.prisma.order.findUnique({ where: { id: report.orderId } });
    if (!order) throw new NotFoundException('Order not found');
    // A cancelled order must stay cancelled — releasing a report against it would silently overwrite that back to
    // REPORT_READY with no warning.
    if (order.status === 'CANCELLED') throw new BadRequestException('This report belongs to a cancelled order and cannot be released');
    // A named report is another report on the booking (e.g. a second test's), not a correction of the first.
    const title = report.title?.trim() || null;
    const isUpdate = order.status === 'REPORT_READY' && !title;

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedReport = await tx.report.update({ where: { id: reportId }, data: { status: 'APPROVED', approvedAt: new Date() } });
      await tx.order.update({
        where: { id: report.orderId },
        data: {
          status: 'REPORT_READY',
          statusLogs: {
            create: {
              status: 'REPORT_READY',
              note: title
                ? `Report "${title}" released`
                : isUpdate
                  ? 'Updated report released'
                  : releasedBy === 'LAB'
                    ? 'Report uploaded by the lab and released'
                    : 'Report approved and released',
              changedBy: releasedBy,
            },
          },
        },
      });
      return updatedReport;
    });

    await this.notifications.notifyUser(order.userId, {
      title: title ? `Your report is ready: ${title}` : isUpdate ? 'Your updated report is ready' : 'Your report is ready',
      body: `Order ${order.orderNumber} — ${title ? `"${title}" has been released` : isUpdate ? 'an updated report has been released' : 'your report has been released'}`,
      // Still an ORDER_STATUS push (the booking timeline reads it); event + reportId let the app open the report itself.
      data: { type: 'ORDER_STATUS', event: 'REPORT', orderId: order.id, reportId, status: 'REPORT_READY' },
    });
    // Fire-and-forget: MailService never throws, and retries/SMTP slowness must not delay the response.
    void this.mail.reportReady(order.userId, { orderNumber: order.orderNumber, orderId: order.id, reportId, ...(title ? { reportTitle: title } : {}) });
    void this.sms.orderSms(order.id, 'reportReady');
    return updated;
  }

  /**
   * Takes back a report that was released by mistake (wrong patient, wrong values...). The report and its file are
   * removed, so the patient can no longer open or download it; the booking's timeline keeps a note of who withdrew
   * it and why. If no released report is left the booking goes back to IN_LAB until the corrected one is uploaded.
   * The patient is told (app/website notification) that the report was withdrawn and a corrected one will follow.
   */
  async withdraw(reportId: string, by: 'ADMIN' | 'LAB', reason: string, labId?: string) {
    const report = await this.prisma.report.findUnique({ where: { id: reportId }, include: { order: true } });
    if (!report || (labId && report.order.labId !== labId)) throw new NotFoundException('Report not found');
    if (report.status !== 'APPROVED') throw new BadRequestException('This report has not been released to the patient — remove it instead');
    const order = report.order;
    const why = reason.trim().slice(0, 300);
    const label = report.title?.trim() ? `Report "${report.title.trim()}"` : 'Report';

    await this.prisma.$transaction(async (tx) => {
      const removed = await tx.report.deleteMany({ where: { id: reportId, status: 'APPROVED' } });
      if (removed.count !== 1) throw new BadRequestException('This report was already withdrawn');
      const left = await tx.report.count({ where: { orderId: order.id, status: 'APPROVED' } });
      const backToLab = left === 0 && order.status === 'REPORT_READY';
      await tx.order.update({
        where: { id: order.id },
        data: {
          ...(backToLab ? { status: 'IN_LAB' } : {}),
          statusLogs: {
            create: {
              status: backToLab ? 'IN_LAB' : order.status,
              note: `${label} withdrawn by ${by === 'LAB' ? 'the lab' : 'admin'}: ${why}`,
              changedBy: by,
            },
          },
        },
      });
    });

    if (report.fileUrl?.startsWith('/uploads/reports/')) {
      await unlink(join(process.cwd(), 'uploads', 'reports', report.fileUrl.slice('/uploads/reports/'.length))).catch(() => undefined);
    }
    this.logger.log(`Report ${reportId} of order ${order.orderNumber} withdrawn by ${by}`);

    await this.notifications.notifyUser(order.userId, {
      title: 'Your report has been withdrawn',
      body: `Order ${order.orderNumber} — the report we shared had an error and has been withdrawn. A corrected report will be shared with you soon.`,
      data: { type: 'ORDER_STATUS', event: 'REPORT_WITHDRAWN', orderId: order.id, status: order.status },
    });
    return { withdrawn: true };
  }
}

@Module({
  imports: [NotificationsModule, MailModule, SmsModule],
  providers: [ReportReleaseService],
  exports: [ReportReleaseService],
})
export class ReportReleaseModule {}
