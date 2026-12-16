import { SmsModule } from '../sms/sms.module.js';
import { AdminCommunicationController } from './admin-communication.controller.js';
import { CareersModule } from '../careers/careers.module.js';
import { AdminCareersController } from '../careers/careers.controller.js';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { SlotsModule } from '../slots/slots.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AdminAuthController } from './admin-auth.controller.js';
import { AdminAuthService } from './admin-auth.service.js';
import { AdminAuthGuard } from './admin-auth.guard.js';
import { AdminDashboardController } from './admin-dashboard.controller.js';
import { AdminPatientsController } from './admin-patients.controller.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminPhlebotomistsController } from './admin-phlebotomists.controller.js';
import { AdminCollectionCentersController } from './admin-collection-centers.controller.js';
import { AdminReportsController } from './admin-reports.controller.js';
import { AdminOffersController } from './admin-offers.controller.js';
import { AdminAppBannersController } from './admin-app-banners.controller.js';
import { AdminHealthBannersController } from './admin-health-banners.controller.js';
import { AdminSeasonalSectionsController } from './admin-seasonal-sections.controller.js';
import { AdminHomeThemesController } from './admin-home-themes.controller.js';
import { AdminSlotsController } from './admin-slots.controller.js';
import { AdminSlotAvailabilityController } from './admin-slot-availability.controller.js';
import { AdminCategoriesController } from './admin-categories.controller.js';
import { AdminParametersController } from './admin-parameters.controller.js';
import { AdminTestsController } from './admin-tests.controller.js';
import { AdminPackagesController } from './admin-packages.controller.js';
import { AdminRadiologyController } from './admin-radiology.controller.js';
import { AdminBlogController } from './admin-blog.controller.js';
import { AdminSettingsController } from './admin-settings.controller.js';
import { AdminPageBannersController } from './admin-page-banners.controller.js';
import { AdminContactQueriesController } from './admin-contact-queries.controller.js';
import { AdminCitiesController } from './admin-cities.controller.js';
import { AdminCallbackRequestsController } from './admin-callback-requests.controller.js';
import { AdminPrescriptionsController } from './admin-prescriptions.controller.js';
import { AdminCouponsController } from './admin-coupons.controller.js';
import { AdminReviewsController } from './admin-reviews.controller.js';
import { AdminFranchiseInquiriesController } from './admin-franchise-inquiries.controller.js';
import { AdminDeviceTokensController } from './admin-device-tokens.controller.js';
import { AdminLabsController } from './admin-labs.controller.js';
import { AdminPincodeNotifyController } from './admin-pincode-notify.controller.js';
import { AdminHomeVisitsController } from './admin-home-visits.controller.js';
import { HomeVisitsModule } from '../home-visits/home-visits.module.js';
import { MailModule } from '../mail/mail.module.js';
import { AdminEmailLogsController } from './admin-email-logs.controller.js';
import { AdminServiceAreaRequestsController } from './admin-service-area-requests.controller.js';
import { AdminResultsController } from './admin-results.controller.js';
import { AdminFaqController } from './admin-faq.controller.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { PincodeNotifyModule } from '../pincode-notify/pincode-notify.module.js';
import { PhlebotomistSchedulingModule } from '../phlebotomist/phlebotomist-scheduling.module.js';
import { CatalogueValidationService } from './catalogue-validation.service.js';
import { ReportGeneratorService } from './report-generator.service.js';
import { ReportReleaseModule } from '../reports/report-release.service.js';
import { OrdersModule } from '../orders/orders.module.js';
import { CouponsModule } from '../coupons/coupons.module.js';
import { AdminBookingsService } from './admin-bookings.service.js';
import { AdminProfileService } from './admin-profile.service.js';
import { AdminLabDashboardService } from './admin-lab-dashboard.service.js';
import { CollectionCentersModule } from '../collection-centers/collection-centers.module.js';

@Module({
  imports: [
    SmsModule,
    CareersModule,
    // Same secret as the patient JwtModule, but every admin token carries type:'admin' and every
    // patient token carries type:'patient' — the two guards each check their own claim, so a
    // token from one realm is never accepted by the other's routes.
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
        signOptions: { expiresIn: Number(config.get('ADMIN_JWT_EXPIRES_IN_HOURS', 12)) * 60 * 60 },
      }),
    }),
    SlotsModule,
    SettingsModule,
    NotificationsModule,
    WalletModule,
    PincodeNotifyModule,
    CollectionCentersModule,
    HomeVisitsModule,
    MailModule,
    PhlebotomistSchedulingModule,
    ReportReleaseModule,
    OrdersModule,
    CouponsModule,
  ],
  controllers: [
    AdminCommunicationController,
    AdminAuthController,
    AdminCareersController,
    AdminDashboardController,
    AdminPatientsController,
    AdminOrdersController,
    AdminPhlebotomistsController,
    AdminCollectionCentersController,
    AdminReportsController,
    AdminOffersController,
    AdminAppBannersController,
    AdminHealthBannersController,
    AdminSeasonalSectionsController,
    AdminHomeThemesController,
    AdminSlotsController,
    AdminSlotAvailabilityController,
    AdminCategoriesController,
    AdminParametersController,
    AdminTestsController,
    AdminPackagesController,
    AdminRadiologyController,
    AdminBlogController,
    AdminSettingsController,
    AdminPageBannersController,
    AdminContactQueriesController,
    AdminCitiesController,
    AdminCallbackRequestsController,
    AdminPrescriptionsController,
    AdminCouponsController,
    AdminReviewsController,
    AdminFranchiseInquiriesController,
    AdminDeviceTokensController,
    AdminLabsController,
    AdminPincodeNotifyController,
    AdminHomeVisitsController,
    AdminEmailLogsController,
    AdminServiceAreaRequestsController,
    AdminResultsController,
    AdminFaqController,
  ],
  providers: [AdminAuthService, AdminProfileService, AdminLabDashboardService, AdminAuthGuard, CatalogueValidationService, ReportGeneratorService, AdminBookingsService],
})
export class AdminModule {}
