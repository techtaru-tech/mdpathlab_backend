import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RazorpayGatewayModule } from '../payments/razorpay-gateway.module.js';
import { ReceiptsModule } from '../receipts/receipts.module.js';
import { CollectionQrController } from './collection-qr.controller.js';
import { CollectionQrService } from './collection-qr.service.js';

@Module({
  imports: [AuthModule, NotificationsModule, RazorpayGatewayModule, ReceiptsModule],
  controllers: [CollectionQrController],
  providers: [CollectionQrService],
  exports: [CollectionQrService],
})
export class CollectionQrModule {}
