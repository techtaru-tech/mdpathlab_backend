import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { CouponsModule } from '../coupons/coupons.module.js';
import { SlotsModule } from '../slots/slots.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { LabsModule } from '../labs/labs.module.js';
import { MailModule } from '../mail/mail.module.js';
import { SmsModule } from '../sms/sms.module.js';
import { OrdersController, ReportsController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { CheckoutSessionsService } from './checkout-sessions.service.js';
import { PhlebotomistRatingService } from './phlebotomist-rating.service.js';
import { AppointmentReminderSweeper } from './appointment-reminder.sweeper.js';
import { RazorpayGatewayModule } from '../payments/razorpay-gateway.module.js';
import { ReceiptsModule } from '../receipts/receipts.module.js';

@Module({
  imports: [AuthModule, CatalogueModule, CouponsModule, SlotsModule, SettingsModule, NotificationsModule, WalletModule, LabsModule, MailModule, SmsModule, RazorpayGatewayModule, ReceiptsModule],
  controllers: [OrdersController, ReportsController],
  providers: [OrdersService, CheckoutSessionsService, PhlebotomistRatingService, AppointmentReminderSweeper],
  exports: [OrdersService, CheckoutSessionsService],
})
export class OrdersModule {}
