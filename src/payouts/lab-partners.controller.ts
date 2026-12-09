import { Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { LabAuthGuard } from '../lab-auth/lab-auth.guard.js';
import type { AdminActor } from '../partners/admin/admin-audit.js';
import { ListPartnersQueryDto, PartnerDecisionDto } from '../partners/dto/partner-admin.dto.js';
import { PartnersService } from '../partners/partners.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateMouDto, MarkPaidDto, StatementQueryDto, WithdrawalDecisionDto, WithdrawalListQueryDto } from './dto/payouts.dto.js';
import { PartnerMouService } from './partner-mou.service.js';
import { PayoutsService } from './payouts.service.js';
import { SetReferralEnabledDto } from '../referrals/dto/referral.dto.js';
import { referredPatients, setReferralEnabled } from '../referrals/referred-patients.js';

type LabRequest = { lab: { labId: string; email: string } };

/** The lab, recorded in the partner history and the audit log the way an admin is ("lab:<id>"). */
const actorOf = (req: LabRequest): AdminActor => ({ sub: `lab:${req.lab.labId}`, email: `${req.lab.email} (lab)` });

/**
 * Lab portal → Doctors & Clinics: a lab manages the doctors / clinics that applied to it, the same way admin does —
 * review the application, set and verify the MOU (commission rates), see their statement, and pay their withdrawals.
 * Every route first checks the partner (or withdrawal) belongs to this lab; another lab's looks like a missing one.
 * Admin keeps full access to all of them on the admin screens.
 */
@Controller('lab/partners')
@UseGuards(LabAuthGuard)
export class LabPartnersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly partners: PartnersService,
    private readonly mous: PartnerMouService,
  ) {}

  private async owned(req: LabRequest, partnerId: string) {
    const p = await this.prisma.referralPartner.findUnique({ where: { id: partnerId }, select: { labId: true } });
    if (!p || p.labId !== req.lab.labId) throw new NotFoundException('Doctor / clinic not found');
  }

  @Get()
  list(@Req() req: LabRequest, @Query() query: ListPartnersQueryDto) {
    return this.partners.adminList({ ...query, labId: req.lab.labId });
  }

  @Get('summary')
  summary(@Req() req: LabRequest) {
    return this.partners.adminSummary(req.lab.labId);
  }

  @Get(':id')
  async get(@Req() req: LabRequest, @Param('id') id: string) {
    await this.owned(req, id);
    return this.partners.adminDetail(id);
  }

  @Post(':id/approve')
  async approve(@Req() req: LabRequest, @Param('id') id: string, @Body() dto: PartnerDecisionDto) {
    await this.owned(req, id);
    return this.partners.adminDecide(id, 'APPROVE', dto.reason, actorOf(req), 'LAB');
  }

  @Post(':id/reject')
  async reject(@Req() req: LabRequest, @Param('id') id: string, @Body() dto: PartnerDecisionDto) {
    await this.owned(req, id);
    return this.partners.adminDecide(id, 'REJECT', dto.reason, actorOf(req), 'LAB');
  }

  @Post(':id/suspend')
  async suspend(@Req() req: LabRequest, @Param('id') id: string, @Body() dto: PartnerDecisionDto) {
    await this.owned(req, id);
    return this.partners.adminDecide(id, 'SUSPEND', dto.reason, actorOf(req), 'LAB');
  }

  @Post(':id/reactivate')
  async reactivate(@Req() req: LabRequest, @Param('id') id: string, @Body() dto: PartnerDecisionDto) {
    await this.owned(req, id);
    return this.partners.adminDecide(id, 'REACTIVATE', dto.reason, actorOf(req), 'LAB');
  }

  // ---------------------------------------------------------------- MOU (commission rates)

  @Get(':id/mous')
  async listMous(@Req() req: LabRequest, @Param('id') id: string) {
    await this.owned(req, id);
    return this.mous.list(id);
  }

  @Post(':id/mous')
  async createMou(@Req() req: LabRequest, @Param('id') id: string, @Body() dto: CreateMouDto) {
    await this.owned(req, id);
    return this.mous.create(id, dto, actorOf(req));
  }

  @Delete(':id/mous/:mouId')
  async withdrawMou(@Req() req: LabRequest, @Param('id') id: string, @Param('mouId') mouId: string) {
    await this.owned(req, id);
    return this.mous.withdraw(id, mouId, actorOf(req));
  }

  @Get(':id/mous/:mouId/pdf')
  async mouPdf(@Req() req: LabRequest, @Param('id') id: string, @Param('mouId') mouId: string) {
    await this.owned(req, id);
    const f = await this.mous.documentPdf(id, mouId);
    return new StreamableFile(f.buffer, { type: 'application/pdf', disposition: `attachment; filename="${f.filename}"` });
  }

  @Post(':id/mous/:mouId/verify')
  async verifyMou(@Req() req: LabRequest, @Param('id') id: string, @Param('mouId') mouId: string) {
    await this.owned(req, id);
    return this.mous.verify(id, mouId, actorOf(req));
  }

  @Post(':id/mous/:mouId/reject')
  async rejectMou(@Req() req: LabRequest, @Param('id') id: string, @Param('mouId') mouId: string, @Body() dto: WithdrawalDecisionDto) {
    await this.owned(req, id);
    return this.mous.reject(id, mouId, dto.reason, actorOf(req));
  }

  // Patients this doctor / clinic brought in by QR or link — the lab can turn each referral on or off.
  @Get(':id/patients')
  async patients(@Req() req: LabRequest, @Param('id') id: string) {
    await this.owned(req, id);
    return referredPatients(this.prisma, id);
  }

  @Post('patients/:userId/enabled')
  setPatientEnabled(@Req() req: LabRequest, @Param('userId') userId: string, @Body() dto: SetReferralEnabledDto) {
    return setReferralEnabled(this.prisma, userId, dto.enabled, actorOf(req), req.lab.labId);
  }

  @Get(':id/statement')
  async statement(@Req() req: LabRequest, @Param('id') id: string, @Query() query: StatementQueryDto) {
    await this.owned(req, id);
    return this.mous.statement(id, query.month);
  }
}

/** Lab portal → withdrawals of its own doctors / clinics: the lab pays them (approve, then record the transfer). */
@Controller('lab/partner-withdrawals')
@UseGuards(LabAuthGuard)
export class LabPartnerWithdrawalsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payouts: PayoutsService,
  ) {}

  private async owned(req: LabRequest, withdrawalId: string) {
    const w = await this.prisma.withdrawalRequest.findUnique({ where: { id: withdrawalId }, select: { partner: { select: { labId: true } } } });
    if (!w) throw new NotFoundException('Withdrawal not found');
    if (w.partner.labId !== req.lab.labId) throw new ForbiddenException('This withdrawal belongs to another lab');
  }

  @Get()
  list(@Req() req: LabRequest, @Query() query: WithdrawalListQueryDto) {
    return this.payouts.adminWithdrawals(query.status, query.page ?? 1, req.lab.labId);
  }

  // Full bank details for the transfer (audited).
  @Get(':id')
  async get(@Req() req: LabRequest, @Param('id') id: string) {
    await this.owned(req, id);
    return this.payouts.adminWithdrawal(id, actorOf(req));
  }

  @Post(':id/approve')
  async approve(@Req() req: LabRequest, @Param('id') id: string) {
    await this.owned(req, id);
    return this.payouts.approve(id, actorOf(req));
  }

  @Post(':id/reject')
  async reject(@Req() req: LabRequest, @Param('id') id: string, @Body() dto: WithdrawalDecisionDto) {
    await this.owned(req, id);
    return this.payouts.reject(id, dto.reason, actorOf(req));
  }

  @Post(':id/paid')
  async paid(@Req() req: LabRequest, @Param('id') id: string, @Body() dto: MarkPaidDto) {
    await this.owned(req, id);
    return this.payouts.markPaid(id, dto.utr, actorOf(req));
  }
}
