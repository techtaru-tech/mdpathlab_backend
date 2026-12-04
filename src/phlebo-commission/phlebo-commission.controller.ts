import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { PhlebotomistAuthGuard } from '../auth/phlebotomist-auth.guard.js';
import { LabAuthGuard } from '../lab-auth/lab-auth.guard.js';
import { AdminAuthGuard } from '../admin/admin-auth.guard.js';
import { AdminPermissionGuard, RequireAdminPermission } from '../partners/admin/admin-permission.guard.js';
import type { AdminActor } from '../partners/admin/admin-audit.js';
import { PhleboCommissionService, type PhleboManager } from './phlebo-commission.service.js';
import { PhleboCommissionSweeper } from './phlebo-commission.sweeper.js';
import {
  AdjustmentDto,
  MarkPaidDto,
  PhleboCommissionSettingsDto,
  RequestWithdrawalDto,
  SaveBankAccountDto,
  SetPhleboRateDto,
  WithdrawalDecisionDto,
  WithdrawalListQueryDto,
} from './phlebo-commission.dto.js';

type PhleboRequest = { phlebotomist: { phlebotomistId: string } };
type LabRequest = { lab: { labId: string } };
type AdminRequest = { admin: AdminActor };

/**
 * Phlebotomist app → commission on the add-on tests they add at the patient's door: earnings, bank account and
 * withdrawal requests (paid by their lab, or admin for central phlebotomists).
 */
@Controller('phlebotomist/commission')
@UseGuards(PhlebotomistAuthGuard)
export class PhleboEarningsController {
  constructor(private readonly commission: PhleboCommissionService) {}

  // Rate, totals (earned / on hold / withdrawable / paid out), entries, bank account, withdrawals.
  @Get()
  earnings(@Req() req: PhleboRequest) {
    return this.commission.earnings(req.phlebotomist.phlebotomistId);
  }

  @Put('bank-account')
  saveBank(@Req() req: PhleboRequest, @Body() dto: SaveBankAccountDto) {
    return this.commission.saveBankAccount(req.phlebotomist.phlebotomistId, dto);
  }

  @Post('withdrawals')
  withdraw(@Req() req: PhleboRequest, @Body() dto: RequestWithdrawalDto) {
    return this.commission.requestWithdrawal(req.phlebotomist.phlebotomistId, dto.amountRupees);
  }

  // Only while it is still REQUESTED (not yet approved).
  @Delete('withdrawals/:id')
  cancel(@Req() req: PhleboRequest, @Param('id') id: string) {
    return this.commission.cancelWithdrawal(req.phlebotomist.phlebotomistId, id);
  }
}

/** The routes a lab and admin share, each on its own path and guard. */
abstract class ManagerRoutes {
  constructor(protected readonly commission: PhleboCommissionService) {}
  protected abstract manager(req: unknown): PhleboManager;

  @Get()
  overview(@Req() req: unknown) {
    return this.commission.managerOverview(this.manager(req));
  }

  // The default % for phlebotomists with no own rate (lab: its phlebotomists; admin: central phlebotomists).
  @Put('default-rate')
  setDefault(@Req() req: unknown, @Body() dto: SetPhleboRateDto) {
    return this.commission.setDefaultRate(this.manager(req), dto.ratePercent);
  }

  @Put('phlebotomists/:id/rate')
  setRate(@Req() req: unknown, @Param('id') id: string, @Body() dto: SetPhleboRateDto) {
    return this.commission.setPhleboRate(this.manager(req), id, dto.ratePercent);
  }

  @Get('phlebotomists/:id/ledger')
  ledger(@Req() req: unknown, @Param('id') id: string) {
    return this.commission.ledger(this.manager(req), id);
  }

  @Post('phlebotomists/:id/adjust')
  adjust(@Req() req: unknown, @Param('id') id: string, @Body() dto: AdjustmentDto) {
    return this.commission.adjust(this.manager(req), id, dto.amountRupees, dto.reason);
  }

  @Get('withdrawals')
  withdrawals(@Req() req: unknown, @Query() q: WithdrawalListQueryDto) {
    return this.commission.withdrawals(this.manager(req), q.status, q.page ?? 1);
  }

  @Get('withdrawals/:id')
  withdrawal(@Req() req: unknown, @Param('id') id: string) {
    return this.commission.withdrawal(this.manager(req), id);
  }

  @Post('withdrawals/:id/approve')
  approve(@Req() req: unknown, @Param('id') id: string) {
    return this.commission.approve(this.manager(req), id);
  }

  @Post('withdrawals/:id/reject')
  reject(@Req() req: unknown, @Param('id') id: string, @Body() dto: WithdrawalDecisionDto) {
    return this.commission.reject(this.manager(req), id, dto.reason);
  }

  @Post('withdrawals/:id/paid')
  paid(@Req() req: unknown, @Param('id') id: string, @Body() dto: MarkPaidDto) {
    return this.commission.markPaid(this.manager(req), id, dto.utr);
  }
}

/** Lab portal: its own phlebotomists' commission rates and withdrawals. */
@Controller('lab/phlebo-commission')
@UseGuards(LabAuthGuard)
export class LabPhleboCommissionController extends ManagerRoutes {
  constructor(commission: PhleboCommissionService) {
    super(commission);
  }
  protected manager(req: unknown): PhleboManager {
    return { kind: 'lab', labId: (req as LabRequest).lab.labId };
  }
}

/** Admin: every phlebotomist (lab and central), plus the hold period and minimum withdrawal. */
@Controller('admin/phlebo-commission')
@UseGuards(AdminAuthGuard, AdminPermissionGuard)
@RequireAdminPermission('PAYOUTS_MANAGE')
export class AdminPhleboCommissionController extends ManagerRoutes {
  constructor(
    commission: PhleboCommissionService,
    private readonly sweeper: PhleboCommissionSweeper,
  ) {
    super(commission);
  }
  protected manager(req: unknown): PhleboManager {
    return { kind: 'admin', id: (req as AdminRequest).admin.sub };
  }

  @Put('settings')
  settings(@Body() dto: PhleboCommissionSettingsDto) {
    return this.commission.updateSettings(dto);
  }

  // Run the commission job now (it also runs every minute).
  @Post('run-now')
  runNow() {
    return this.sweeper.runOnce();
  }
}
