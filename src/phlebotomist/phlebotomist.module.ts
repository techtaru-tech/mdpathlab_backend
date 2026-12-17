import { SmsModule } from '../sms/sms.module.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { MailModule } from '../mail/mail.module.js';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { CollectionQrModule } from '../collection-qr/collection-qr.module.js';
import { ReceiptsModule } from '../receipts/receipts.module.js';
import { OrderTubesModule } from '../order-tubes/order-tubes.module.js';
import { PhlebotomistContentController } from './phlebotomist-content.controller.js';
import { PhlebotomistOrdersController } from './phlebotomist-orders.controller.js';
import { PhlebotomistOrdersService } from './phlebotomist-orders.service.js';
import { PhlebotomistSamplePhotosController } from './phlebotomist-sample-photos.controller.js';

@Module({
  imports: [AuthModule, NotificationsModule, MailModule, SettingsModule, CatalogueModule, SmsModule, CollectionQrModule, ReceiptsModule, OrderTubesModule],
  controllers: [PhlebotomistOrdersController, PhlebotomistContentController, PhlebotomistSamplePhotosController],
  providers: [PhlebotomistOrdersService],
})
export class PhlebotomistModule {}
