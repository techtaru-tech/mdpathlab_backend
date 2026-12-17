import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { SignUploadUrlsInterceptor } from './common/signed-upload-urls.js';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CatalogueModule } from './catalogue/catalogue.module.js';
import { PatientsModule } from './patients/patients.module.js';
import { CartModule } from './cart/cart.module.js';
import { SlotsModule } from './slots/slots.module.js';
import { CouponsModule } from './coupons/coupons.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { OffersModule } from './offers/offers.module.js';
import { CollectionCentersModule } from './collection-centers/collection-centers.module.js';
import { BlogModule } from './blog/blog.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { PhlebotomistModule } from './phlebotomist/phlebotomist.module.js';
import { OrderAddOnsModule } from './order-add-ons/order-add-ons.module.js';
import { ContactModule } from './contact/contact.module.js';
import { CitiesModule } from './cities/cities.module.js';
import { CallbackRequestsModule } from './callback-requests/callback-requests.module.js';
import { PrescriptionsModule } from './prescriptions/prescriptions.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { AdminModule } from './admin/admin.module.js';
import { WalletModule } from './wallet/wallet.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { StatsModule } from './stats/stats.module.js';
import { FranchiseModule } from './franchise/franchise.module.js';
import { CareersModule } from './careers/careers.module.js';
import { LabsModule } from './labs/labs.module.js';
import { PincodeNotifyModule } from './pincode-notify/pincode-notify.module.js';
import { HomeVisitsModule } from './home-visits/home-visits.module.js';
import { OrderTubesModule } from './order-tubes/order-tubes.module.js';
import { MailModule } from './mail/mail.module.js';
import { LabAuthModule } from './lab-auth/lab-auth.module.js';
import { LabModule } from './lab/lab.module.js';
import { SupportModule } from './support/support.module.js';
import { HomeModule } from './home/home.module.js';
import { PartnersModule } from './partners/partners.module.js';
import { ReferralsModule } from './referrals/referrals.module.js';
import { PayoutsModule } from './payouts/payouts.module.js';
import { PhleboCommissionModule } from './phlebo-commission/phlebo-commission.module.js';
import { LabSettlementsModule } from './lab-settlements/lab-settlements.module.js';
import { PartnerBookingsModule } from './partner-bookings/partner-bookings.module.js';
import { ReceiptsModule } from './receipts/receipts.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // General per-visitor limit. One page load sends several requests, so 60/min was hit by ordinary browsing; the
    // sensitive routes (OTP request/verify, logins) keep their own much stricter @Throttle limits.
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 300 }] }),
    PrismaModule,
    RedisModule,
    AuthModule,
    CatalogueModule,
    PatientsModule,
    CartModule,
    SlotsModule,
    CouponsModule,
    OrdersModule,
    PaymentsModule,
    OffersModule,
    CollectionCentersModule,
    BlogModule,
    SettingsModule,
    PhlebotomistModule,
    OrderAddOnsModule,
    ContactModule,
    CitiesModule,
    CallbackRequestsModule,
    PrescriptionsModule,
    NotificationsModule,
    AdminModule,
    WalletModule,
    ReviewsModule,
    StatsModule,
    FranchiseModule,
    CareersModule,
    LabsModule,
    PincodeNotifyModule,
    HomeVisitsModule,
    OrderTubesModule,
    MailModule,
    LabAuthModule,
    LabModule,
    SupportModule,
    HomeModule,
    PartnersModule,
    ReferralsModule,
    PayoutsModule,
    PhleboCommissionModule,
    LabSettlementsModule,
    PartnerBookingsModule,
    ReceiptsModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_INTERCEPTOR, useClass: SignUploadUrlsInterceptor }],
})
export class AppModule {}
