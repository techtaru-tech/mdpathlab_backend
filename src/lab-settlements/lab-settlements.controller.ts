import { BadRequestException, Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, NotEquals } from 'class-validator';
import type { CartItemType } from '@prisma/client';
import { LabAuthGuard } from '../lab-auth/lab-auth.guard.js';
import { AdminAuthGuard } from '../admin/admin-auth.guard.js';
import { AdminPermissionGuard, RequireAdminPermission } from '../partners/admin/admin-permission.guard.js';
import type { AdminActor } from '../partners/admin/admin-audit.js';
import { LabSettlementsService } from './lab-settlements.service.js';
import { LabSettlementsSweeper } from './lab-settlements.sweeper.js';

const FEE_TYPES = ['PERCENT', 'FLAT'] as const;
const ITEM_TYPES = ['PARAMETER', 'PROFILE', 'PACKAGE', 'RADIOLOGY'] as const;

export class LabFeeDto {
  @IsIn(FEE_TYPES)
  type!: (typeof FEE_TYPES)[number];

  // % (0–100) or ₹ per test, up to 2 decimals.
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000)
  value!: number;
}

export class ItemFeeDto {
  @IsOptional()
  @IsIn(FEE_TYPES)
  type?: (typeof FEE_TYPES)[number];

  // Leave out (or null) to remove the test's own fee — the lab's default then applies.
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000)
  value?: number | null;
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

  @Put('labs/:labId/fee')
  setFee(@Param('labId') labId: string, @Body() dto: LabFeeDto) {
    return this.settlements.setLabFee(labId, dto.type, dto.value);
  }

  @Put('labs/:labId/items/:itemType/:itemId/fee')
  setItemFee(@Param('labId') labId: string, @Param('itemType') itemType: string, @Param('itemId') itemId: string, @Body() dto: ItemFeeDto) {
    if (!(ITEM_TYPES as readonly string[]).includes(itemType)) throw new BadRequestException('Unknown item type');
    const fee = dto.value == null || !dto.type ? null : { type: dto.type, value: dto.value };
    return this.settlements.setItemFee(labId, itemType as CartItemType, itemId, fee);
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
