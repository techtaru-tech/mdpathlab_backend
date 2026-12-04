import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LabAuthModule } from '../lab-auth/lab-auth.module.js';
import { AdminAuthGuard } from '../admin/admin-auth.guard.js';
import { AdminPermissionGuard } from '../partners/admin/admin-permission.guard.js';
import { BankCrypto } from '../payouts/bank-crypto.js';
import { AdminPhleboCommissionController, LabPhleboCommissionController, PhleboEarningsController } from './phlebo-commission.controller.js';
import { PhleboCommissionService } from './phlebo-commission.service.js';
import { PhleboCommissionSweeper } from './phlebo-commission.sweeper.js';

/** Phlebotomist commission on door add-ons. Self-contained: no other module imports it. */
@Module({
  imports: [AuthModule, LabAuthModule],
  controllers: [PhleboEarningsController, LabPhleboCommissionController, AdminPhleboCommissionController],
  providers: [PhleboCommissionService, PhleboCommissionSweeper, BankCrypto, AdminAuthGuard, AdminPermissionGuard],
})
export class PhleboCommissionModule {}
