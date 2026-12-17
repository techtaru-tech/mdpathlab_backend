import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LabAuthModule } from '../lab-auth/lab-auth.module.js';
import {
  AdminOrderTubesController,
  LabOrderTubesController,
  PhlebotomistOrderTubesController,
  PhlebotomistTubeTypesController,
  PhlebotomistVisitTubesController,
} from './order-tubes.controller.js';
import { OrderTubesService } from './order-tubes.service.js';

@Module({
  imports: [AuthModule, LabAuthModule],
  controllers: [PhlebotomistOrderTubesController, PhlebotomistVisitTubesController, PhlebotomistTubeTypesController, LabOrderTubesController, AdminOrderTubesController],
  providers: [OrderTubesService],
  exports: [OrderTubesService],
})
export class OrderTubesModule {}
