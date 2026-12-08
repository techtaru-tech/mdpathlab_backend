import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, NotEquals } from 'class-validator';
import { LabAuthGuard } from '../lab-auth/lab-auth.guard.js';
import { AdminAuthGuard } from '../admin/admin-auth.guard.js';
import { AdminPermissionGuard, RequireAdminPermission } from '../partners/admin/admin-permission.guard.js';
import type { AdminActor } from '../partners/admin/admin-audit.js';
import { LabSettlementsService } from './lab-settlements.service.js';
import { LabSettlementsSweeper } from './lab-settlements.sweeper.js';

export class LabRatesDto {
  // MD Path Lab's % on Routine / Special / Package tests (0–100, up to 2 decimals).
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  routinePercent!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  specialPercent!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  packagePercent!: number;
}

export class TransferDto {
  @IsIn(['TO_LAB', 'FROM_LAB'])
  direction!: 'TO_LAB' | 'FROM_LAB';

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10_000_000)
  amountRupees!: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value))
  @Matches(/^[A-Z0-9]{6,30}$/, { message: 'Enter the bank transaction reference (UTR), 6–30 letters/digits' })
  utr!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class LabAdjustmentDto {
  // Rupees; positive → MD Path Lab owes the lab more, negative → less.
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-10_000_000)
  @Max(10_000_000)
  @NotEquals(0)
  amountRupees!: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

type AdminRequest = { admin: AdminActor };
type LabRequest = { lab: { labId: string } };

/** Admin: MD Path Lab's fee per lab (and per test), each lab's statement, and recording money that moves. */
@Controller('admin/lab-settlements')
@UseGuards(AdminAuthGuard, AdminPermissionGuard)
@RequireAdminPermission('PAYOUTS_MANAGE')
export class AdminLabSettlementsController {
  constructor(
    private readonly settlements: LabSettlementsService,
    private readonly sweeper: LabSettlementsSweeper,
  ) {}

  @Get()
  overview() {
    return this.settlements.overview();
  }

  @Get('labs/:labId')
  lab(@Param('labId') labId: string) {
    return this.settlements.labDetail(labId);
  }

  @Put('labs/:labId/rates')
  setRates(@Param('labId') labId: string, @Body() dto: LabRatesDto) {
    return this.settlements.setRates(labId, { ROUTINE: dto.routinePercent, SPECIAL: dto.specialPercent, PACKAGE: dto.packagePercent });
  }

  @Post('labs/:labId/transfers')
  transfer(@Req() req: AdminRequest, @Param('labId') labId: string, @Body() dto: TransferDto) {
    return this.settlements.recordTransfer(labId, dto, req.admin.sub);
  }

  @Post('labs/:labId/adjust')
  adjust(@Req() req: AdminRequest, @Param('labId') labId: string, @Body() dto: LabAdjustmentDto) {
    return this.settlements.adjust(labId, dto.amountRupees, dto.reason, req.admin.sub);
  }

  // Run the settlement job now (it also runs every minute).
  @Post('run-now')
  runNow() {
    return this.sweeper.runOnce();
  }
}

/** Lab portal: its own fee and statement with MD Path Lab (read-only). */
@Controller('lab/settlement')
@UseGuards(LabAuthGuard)
export class LabSettlementController {
  constructor(private readonly settlements: LabSettlementsService) {}

  @Get()
  get(@Req() req: LabRequest) {
    return this.settlements.labDetail(req.lab.labId);
  }
}
