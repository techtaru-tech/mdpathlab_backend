import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { MailModule } from '../mail/mail.module.js';
import { SmsModule } from '../sms/sms.module.js';
import { AdminAuthGuard } from '../admin/admin-auth.guard.js';
import { AdminReceiptSettingsController, AdminReceiptsController, PatientOrderReceiptsController, PatientReceiptsController } from './receipts.controller.js';
import { ReceiptsService } from './receipts.service.js';

/** Payment receipts: one numbered receipt per payment, its PDF, and sending it by email / SMS / WhatsApp. Imported by
 * every module where a booking's payment is received, so each can record and send the receipt. */
@Module({
  imports: [AuthModule, SettingsModule, MailModule, SmsModule],
  controllers: [PatientOrderReceiptsController, PatientReceiptsController, AdminReceiptsController, AdminReceiptSettingsController],
  providers: [ReceiptsService, AdminAuthGuard],
  exports: [ReceiptsService],
})
export class ReceiptsModule {}
