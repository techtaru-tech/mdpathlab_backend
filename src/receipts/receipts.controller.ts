import { Body, Controller, Get, NotFoundException, Param, Post, Put, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { AdminAuthGuard } from '../admin/admin-auth.guard.js';
import { LabAuthGuard } from '../lab-auth/lab-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { SmsService } from '../sms/sms.service.js';
import { ReceiptsService } from './receipts.service.js';

/** `inline` opens in the browser's PDF viewer (view / print); otherwise it downloads. */
const pdfFile = (r: { pdf: Buffer; fileName: string }, inline = false) =>
  new StreamableFile(r.pdf, { type: 'application/pdf', disposition: `${inline ? 'inline' : 'attachment'}; filename="${r.fileName}"` });

export class PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class PdfQueryDto {
  @IsOptional()
  @IsIn(['inline', 'attachment'])
  disposition?: 'inline' | 'attachment';
}

// ---------------------------------------------------------------- patient (website and app)

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class PatientOrderReceiptsController {
  constructor(private readonly receipts: ReceiptsService) {}

  /** The booking's receipts — one per payment received. */
  @Get(':id/receipts')
  list(@Req() req: any, @Param('id') id: string) {
    return this.receipts.listForOrder(id, req.user.sub);
  }

  /** The booking's latest receipt as a PDF. */
  @Get(':id/receipt')
  async latest(@Req() req: any, @Param('id') id: string) {
    return pdfFile(await this.receipts.latestPdfForPatient(req.user.sub, id));
  }
}

@Controller('receipts')
@UseGuards(JwtAuthGuard)
export class PatientReceiptsController {
  constructor(private readonly receipts: ReceiptsService) {}

  /** Payment history: every payment the patient made, newest first. */
  @Get()
  history(@Req() req: any, @Query() q: PageQueryDto) {
    return this.receipts.listForUser(req.user.sub, q.page ?? 1, q.limit ?? 20);
  }

  @Get(':id/pdf')
  async pdf(@Req() req: any, @Param('id') id: string, @Query() q: PdfQueryDto) {
    return pdfFile(await this.receipts.pdfForPatient(req.user.sub, id), q.disposition === 'inline');
  }
}

// ---------------------------------------------------------------- admin

export class ResendReceiptDto {
  @IsIn(['EMAIL', 'SMS', 'WHATSAPP'])
  channel!: 'EMAIL' | 'SMS' | 'WHATSAPP';
}

export class RecordPaymentDto {
  @IsIn(['CASH', 'UPI'])
  mode!: 'CASH' | 'UPI';

  /** Rupees taken now. Left out = everything still due; less = a part payment (centre visits). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000000)
  amount?: number;
}

@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminReceiptsController {
  constructor(private readonly receipts: ReceiptsService) {}

  /** The booking's receipts and where each was sent. */
  @Get('orders/:id/receipts')
  forOrder(@Param('id') id: string) {
    return this.receipts.listForOrderAdmin(id);
  }

  /** Records cash / UPI taken at the centre (or outside the phlebotomist app); the receipt goes out. */
  @Post('orders/:id/record-payment')
  recordPayment(@Req() req: any, @Param('id') id: string, @Body() dto: RecordPaymentDto) {
    return this.receipts.recordCollection(id, dto.mode, req.admin.email, 'admin', dto.amount);
  }

  /** To collect at the centre, paid so far in parts, still due. */
  @Get('orders/:id/collection-due')
  due(@Param('id') id: string) {
    return this.receipts.collectionDue(id);
  }

  /** A patient's payment history. */
  @Get('patients/:id/receipts')
  forPatient(@Param('id') id: string, @Query() q: PageQueryDto) {
    return this.receipts.listForUser(id, q.page ?? 1, q.limit ?? 20);
  }

  @Get('receipts/:id/pdf')
  async pdf(@Param('id') id: string, @Query() q: PdfQueryDto) {
    return pdfFile(await this.receipts.pdfForAdmin(id), q.disposition === 'inline');
  }

  /** Sends the receipt to the patient again on one channel. */
  @Post('receipts/:id/send')
  resend(@Req() req: any, @Param('id') id: string, @Body() dto: ResendReceiptDto) {
    return this.receipts.resend(id, dto.channel, req.admin.email);
  }
}

export class UpdateReceiptSettingsDto {
  @IsOptional()
  @IsBoolean()
  emailReceiptEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  smsReceiptEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  whatsappReceiptEnabled?: boolean;

  // Blank clears it.
  @IsOptional()
  @IsString()
  @Matches(/^(\d{5,25})?$/, { message: 'Phone number ID is the long number from Meta (WhatsApp → API setup), digits only' })
  whatsappPhoneNumberId?: string;

  // Write-only. Blank / omitted keeps the saved token.
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  whatsappAccessToken?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9_]{1,512}$/, { message: 'Template name: lower-case letters, digits and underscores, exactly as approved in Meta' })
  whatsappReceiptTemplate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z]{2,3}(_[A-Z]{2})?$/, { message: 'Language code as in Meta, e.g. en, en_US, hi' })
  whatsappTemplateLanguage?: string;
}

/** Admin → Settings → Receipts: which channels send the receipt automatically. The WhatsApp token is never sent back. */
@Controller('admin/settings/receipts')
@UseGuards(AdminAuthGuard)
export class AdminReceiptSettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly sms: SmsService,
  ) {}

  private view(s: Awaited<ReturnType<SettingsService['getOrCreate']>>) {
    return {
      emailReceiptEnabled: s.emailReceiptEnabled,
      smsReceiptEnabled: s.smsReceiptEnabled,
      // SMS needs the gateway and the receipt's DLT template on the server.
      smsTemplateReady: this.sms.hasTemplate('paymentReceipt'),
      whatsappReceiptEnabled: s.whatsappReceiptEnabled,
      whatsappPhoneNumberId: s.whatsappPhoneNumberId,
      hasWhatsappAccessToken: Boolean(s.whatsappAccessToken),
      whatsappReceiptTemplate: s.whatsappReceiptTemplate,
      whatsappTemplateLanguage: s.whatsappTemplateLanguage,
    };
  }

  @Get()
  async get() {
    return this.view(await this.settings.getOrCreate());
  }

  @Put()
  async update(@Body() dto: UpdateReceiptSettingsDto) {
    const existing = await this.settings.getOrCreate();
    const updated = await this.prisma.siteSetting.update({
      where: { id: existing.id },
      data: {
        ...(dto.emailReceiptEnabled !== undefined ? { emailReceiptEnabled: dto.emailReceiptEnabled } : {}),
        ...(dto.smsReceiptEnabled !== undefined ? { smsReceiptEnabled: dto.smsReceiptEnabled } : {}),
        ...(dto.whatsappReceiptEnabled !== undefined ? { whatsappReceiptEnabled: dto.whatsappReceiptEnabled } : {}),
        ...(dto.whatsappPhoneNumberId !== undefined ? { whatsappPhoneNumberId: dto.whatsappPhoneNumberId.trim() || null } : {}),
        ...(dto.whatsappAccessToken?.trim() ? { whatsappAccessToken: dto.whatsappAccessToken.trim() } : {}),
        ...(dto.whatsappReceiptTemplate ? { whatsappReceiptTemplate: dto.whatsappReceiptTemplate } : {}),
        ...(dto.whatsappTemplateLanguage ? { whatsappTemplateLanguage: dto.whatsappTemplateLanguage } : {}),
      },
    });
    return this.view(updated);
  }
}

/**
 * Lab portal → booking → Payment receipts: the same as admin's, for the lab's own bookings only (another lab's
 * booking or receipt looks like a missing one).
 */
@Controller('lab')
@UseGuards(LabAuthGuard)
export class LabReceiptsController {
  constructor(
    private readonly receipts: ReceiptsService,
    private readonly prisma: PrismaService,
  ) {}

  private async ownOrder(req: any, orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { labId: true } });
    if (!order || order.labId !== req.lab.labId) throw new NotFoundException('Order not found');
  }

  private async ownReceipt(req: any, receiptId: string) {
    const r = await this.prisma.paymentReceipt.findUnique({ where: { id: receiptId }, select: { order: { select: { labId: true } } } });
    if (!r || r.order.labId !== req.lab.labId) throw new NotFoundException('Receipt not found');
  }

  @Get('orders/:id/receipts')
  async forOrder(@Req() req: any, @Param('id') id: string) {
    await this.ownOrder(req, id);
    return this.receipts.listForOrderAdmin(id);
  }

  /** Cash / UPI the lab took at its centre (or outside the phlebotomist app); the receipt goes out. */
  @Post('orders/:id/record-payment')
  async recordPayment(@Req() req: any, @Param('id') id: string, @Body() dto: RecordPaymentDto) {
    await this.ownOrder(req, id);
    return this.receipts.recordCollection(id, dto.mode, `${req.lab.email} (lab)`, 'lab', dto.amount);
  }

  @Get('orders/:id/collection-due')
  async due(@Req() req: any, @Param('id') id: string) {
    await this.ownOrder(req, id);
    return this.receipts.collectionDue(id);
  }

  /** A patient's payment history — only payments on this lab's bookings. */
  @Get('patients/:id/receipts')
  forPatient(@Req() req: any, @Param('id') id: string, @Query() q: PageQueryDto) {
    return this.receipts.listForUser(id, q.page ?? 1, q.limit ?? 20, req.lab.labId);
  }

  @Get('receipts/:id/pdf')
  async pdf(@Req() req: any, @Param('id') id: string, @Query() q: PdfQueryDto) {
    await this.ownReceipt(req, id);
    return pdfFile(await this.receipts.pdfForAdmin(id), q.disposition === 'inline');
  }

  @Post('receipts/:id/send')
  async resend(@Req() req: any, @Param('id') id: string, @Body() dto: ResendReceiptDto) {
    await this.ownReceipt(req, id);
    return this.receipts.resend(id, dto.channel, `${req.lab.email} (lab)`);
  }
}
