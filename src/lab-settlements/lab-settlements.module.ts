import { Module } from '@nestjs/common';
import { LabAuthModule } from '../lab-auth/lab-auth.module.js';
import { AdminAuthGuard } from '../admin/admin-auth.guard.js';
import { AdminPermissionGuard } from '../partners/admin/admin-permission.guard.js';
import { AdminLabSettlementsController, LabSettlementController } from './lab-settlements.controller.js';
import { LabSettlementsService } from './lab-settlements.service.js';
import { LabSettlementsSweeper } from './lab-settlements.sweeper.js';

/** MD Path Lab ↔ partner lab settlements. Self-contained: no other module imports it. */
@Module({
  imports: [LabAuthModule],
  controllers: [AdminLabSettlementsController, LabSettlementController],
  providers: [LabSettlementsService, LabSettlementsSweeper, AdminAuthGuard, AdminPermissionGuard],
})
export class LabSettlementsModule {}
