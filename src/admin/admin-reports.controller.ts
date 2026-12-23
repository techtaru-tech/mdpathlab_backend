import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import {
  BadRequestException,
  Body,
  Controller,
  NotFoundException,
  Param,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { AdminAuthGuard } from './admin-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReportReleaseService } from '../reports/report-release.service.js';
import { WithdrawReportDto } from '../reports/withdraw-report.dto.js';
import { cleanReportTitle } from '../reports/report-title.js';
import { ReportGeneratorService } from './report-generator.service.js';

const storage = diskStorage({
  destination: join(process.cwd(), 'uploads', 'reports'),
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname)}`),
});

@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminReportsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportGenerator: ReportGeneratorService,
    private readonly release: ReportReleaseService,
  ) {}

  // Auto-generates a PDF from the lab's entered result values (ReportGeneratorService) instead
  // of admin uploading one by hand — lands in the exact same PENDING-review state as a manual
  // upload, so approval/release/download all go through the one existing path either way.
  @Post('orders/:id/reports/generate')
  async generateReport(@Req() req: any, @Param('id') orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');

    const { fileUrl } = await this.reportGenerator.generate(orderId);

    return this.prisma.report.create({
      data: { orderId, fileUrl, status: 'UPLOADED', uploadedBy: `${req.admin.email} (auto-generated)` },
    });
  }

  @Post('orders/:id/reports')
  @UseInterceptors(FileInterceptor('file', { storage, limits: { fileSize: 15 * 1024 * 1024 } }))
  // `title` (form field): the report's name for the patient — required once the booking already has a report, the
  // same rule as a lab's upload, so the patient can tell the reports apart.
  async upload(@Req() req: any, @Param('id') orderId: string, @UploadedFile() file: Express.Multer.File, @Body('title') titleRaw?: string) {
    if (!file) throw new BadRequestException('No file uploaded');
    if (file.mimetype !== 'application/pdf') throw new BadRequestException('Reports must be a PDF');

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');

    const title = cleanReportTitle(titleRaw);
    if (title && title.length < 2) throw new BadRequestException('Give the report a name of at least 2 characters');
    if (!title && (await this.prisma.report.count({ where: { orderId } })) > 0) {
      throw new BadRequestException('This booking already has a report — give this one a name (e.g. "Vitamin D report") so the patient can tell them apart');
    }

    return this.prisma.report.create({
      data: {
        orderId,
        title,
        fileUrl: `/uploads/reports/${file.filename}`,
        status: 'UPLOADED',
        uploadedBy: req.admin.email,
      },
    });
  }

  // Release to the patient (also what a lab's upload does straight away — see ReportReleaseService).
  // Takes back a released report (sent by mistake). The patient is notified; the reason goes on the booking timeline.
  @Post('reports/:reportId/withdraw')
  withdraw(@Param('reportId') reportId: string, @Body() dto: WithdrawReportDto) {
    return this.release.withdraw(reportId, 'ADMIN', dto.reason);
  }

  @Post('reports/:reportId/approve')
  approve(@Param('reportId') reportId: string) {
    return this.release.release(reportId, 'ADMIN');
  }
}
