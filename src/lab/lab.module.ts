import { WalletModule } from '../wallet/wallet.module.js';
import { SmsModule } from '../sms/sms.module.js';
import { Module } from '@nestjs/common';
import { LabAuthModule } from '../lab-auth/lab-auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { MailModule } from '../mail/mail.module.js';
import { CareersModule } from '../careers/careers.module.js';
import { LabCareersController } from '../careers/careers.controller.js';
import { PhlebotomistSchedulingModule } from '../phlebotomist/phlebotomist-scheduling.module.js';
import { LabOrdersController } from './lab-orders.controller.js';
import { LabOrdersService } from './lab-orders.service.js';
import { LabPhlebotomistsController } from './lab-phlebotomists.controller.js';
import { LabResultsController } from './lab-results.controller.js';
import { LabResultsService } from './lab-results.service.js';
import { LabCatalogueController } from './lab-catalogue.controller.js';
import { LabPrescriptionsController } from './lab-prescriptions.controller.js';
import { LabServiceAreasController } from './lab-service-areas.controller.js';
import { LabReportsController } from './lab-reports.controller.js';
import { ReportReleaseModule } from '../reports/report-release.service.js';
import { SlotsModule } from '../slots/slots.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { LabBookingsController } from './lab-bookings.controller.js';
import { LabBookingsService } from './lab-bookings.service.js';

@Module({
  imports: [LabAuthModule, ReportReleaseModule, NotificationsModule, PhlebotomistSchedulingModule, MailModule, SmsModule, WalletModule, CareersModule, SlotsModule, AuthModule, OrdersModule],
  controllers: [LabOrdersController, LabPhlebotomistsController, LabResultsController, LabReportsController, LabCatalogueController, LabPrescriptionsController, LabServiceAreasController, LabCareersController, LabBookingsController],
  providers: [LabOrdersService, LabResultsService, LabBookingsService],
})
export class LabModule {}
