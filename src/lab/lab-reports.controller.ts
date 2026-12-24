import { randomUUID } from 'crypto';
import { mkdirSync } from 'fs';
import { open, unlink } from 'fs/promises';
import { join } from 'path';
import { BadRequestException, Body, Controller, Delete, NotFoundException, Param, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { diskStorage } from 'multer';
import { LabAuthGuard } from '../lab-auth/lab-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ReportReleaseService } from '../reports/report-release.service.js';
import { WithdrawReportDto } from '../reports/withdraw-report.dto.js';
import { cleanReportTitle } from '../reports/report-title.js';

const REPORTS_DIR = join(process.cwd(), 'uploads', 'reports');
// multer never creates its destination (see admin-settings.controller.ts for the incident this guards against).
mkdirSync(REPORTS_DIR, { recursive: true });

const storage = diskStorage({
  destination: REPORTS_DIR,
  // Always a random name with a fixed extension — nothing from the uploaded file name reaches the disk path.
  filename: (_req, _file, cb) => cb(null, `${randomUUID()}.pdf`),
});

// The same mark the admin screen shows next to a report this lab uploaded.
const LAB_SUFFIX = ' (lab)';
// A lab may upload once the sample is with it; REPORT_READY allows a corrected report (released again by admin).
const UPLOAD_STATUSES = ['SAMPLE_COLLECTED', 'IN_LAB', 'REPORT_READY'];

type LabRequest = { lab: { labId: string; email: string } };

async function isPdf(path: string): Promise<boolean> {
  const fh = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(5), 0, 5, 0);
    return bytesRead === 5 && buffer.toString('latin1') === '%PDF-';
  } finally {
    await fh.close();
  }
}

/**
 * A partner lab uploads the PDF report for one of its own bookings, and it is released to the patient straight away
 * (no admin approval): the booking becomes REPORT_READY and the patient is notified — the same release admin's
 * "Approve & release" does (ReportReleaseService). A released report can't be removed (the patient may already have
 * it); a mistake is fixed by uploading a corrected report, which the patient is told about as an updated report.
 */
@Controller('lab/orders/:orderId/reports')
@UseGuards(LabAuthGuard)
export class LabReportsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly release: ReportReleaseService,
  ) {}

  private async ownedOrder(labId: string, orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true, labId: true, status: true, orderNumber: true } });
    // Another lab's order looks exactly like a missing one.
    if (!order || order.labId !== labId) throw new NotFoundException('Order not found');
    return order;
  }

  private reports(orderId: string) {
    return this.prisma.report.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      storage,
      limits: { fileSize: 15 * 1024 * 1024, files: 1 },
      fileFilter: (_req, file, cb) => cb(null, file.mimetype === 'application/pdf'),
    }),
  )
  // `title` (form field): the report's name for the patient, e.g. "Vitamin D report". Required once the booking already
  // has a report — e.g. one test's report came first and this is the next one — so the patient can tell them apart.
  async upload(
    @Req() req: LabRequest,
    @Param('orderId') orderId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('title') titleRaw?: string,
  ) {
    if (!file) throw new BadRequestException('Choose the report PDF to upload');
    let reportId: string;
    try {
      // The browser's content type is only a claim — the file itself must be a PDF.
      if (!(await isPdf(file.path))) throw new BadRequestException('Reports must be a PDF');
      const order = await this.ownedOrder(req.lab.labId, orderId);
      if (order.status === 'CANCELLED') throw new BadRequestException('This booking is cancelled');
      if (!UPLOAD_STATUSES.includes(order.status)) throw new BadRequestException('A report can be uploaded once the sample has been collected');
      const title = cleanReportTitle(titleRaw);
      if (title && title.length < 2) throw new BadRequestException('Give the report a name of at least 2 characters');
      if (!title && (await this.prisma.report.count({ where: { orderId } })) > 0) {
        throw new BadRequestException('This booking already has a report — give this one a name (e.g. "Vitamin D report") so the patient can tell them apart');
      }
      reportId = (
        await this.prisma.report.create({
          data: { orderId, title, fileUrl: `/uploads/reports/${file.filename}`, status: 'UPLOADED', uploadedBy: `${req.lab.email}${LAB_SUFFIX}` },
        })
      ).id;
    } catch (err) {
      await unlink(file.path).catch(() => undefined);
      throw err;
    }
    // Not sent yet: the lab checks the file, then uses "Approve & release" (same as admin).
    return this.reports(orderId);
  }

  // Sends an uploaded report to the patient: booking becomes REPORT_READY, patient notified (app, email, SMS).
  @Post(':reportId/approve')
  async approve(@Req() req: LabRequest, @Param('orderId') orderId: string, @Param('reportId') reportId: string) {
    const order = await this.ownedOrder(req.lab.labId, orderId);
    const report = await this.prisma.report.findFirst({ where: { id: reportId, orderId }, select: { status: true } });
    if (!report) throw new NotFoundException('Report not found');
    if (report.status === 'APPROVED') throw new BadRequestException('This report has already been sent to the patient');
    await this.release.release(reportId, 'LAB');
    void this.notifications.notifyAdmins({
      title: 'Lab released a report',
      body: `Order ${order.orderNumber} — the lab approved the report and it has been sent to the patient.`,
      data: { type: 'LAB_REPORT_UPLOADED', orderId },
    });
    return this.reports(orderId);
  }

  // Takes back a report already released to the patient (sent by mistake). The patient is notified.
  @Post(':reportId/withdraw')
  async withdraw(@Req() req: LabRequest, @Param('orderId') orderId: string, @Param('reportId') reportId: string, @Body() dto: WithdrawReportDto) {
    await this.ownedOrder(req.lab.labId, orderId);
    const report = await this.prisma.report.findFirst({ where: { id: reportId, orderId }, select: { id: true } });
    if (!report) throw new NotFoundException('Report not found');
    await this.release.withdraw(reportId, 'LAB', dto.reason, req.lab.labId);
    return this.reports(orderId);
  }

  // Only a report this lab uploaded, and only before admin has approved (released) it.
  @Delete(':reportId')
  async remove(@Req() req: LabRequest, @Param('orderId') orderId: string, @Param('reportId') reportId: string) {
    await this.ownedOrder(req.lab.labId, orderId);
    const report = await this.prisma.report.findFirst({ where: { id: reportId, orderId } });
    if (!report) throw new NotFoundException('Report not found');
    if (report.uploadedBy !== `${req.lab.email}${LAB_SUFFIX}`) throw new BadRequestException('Only reports your lab uploaded can be removed');
    const removed = await this.prisma.report.deleteMany({ where: { id: reportId, status: { not: 'APPROVED' } } });
    if (removed.count !== 1) throw new BadRequestException('This report has already been released to the patient and cannot be removed');
    if (report.fileUrl?.startsWith('/uploads/reports/')) {
      await unlink(join(REPORTS_DIR, report.fileUrl.slice('/uploads/reports/'.length))).catch(() => undefined);
    }
    return this.reports(orderId);
  }
}
