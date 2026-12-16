-- Health banners: seasonal slider on the customer app's Home screen.
CREATE TYPE "HealthBannerLinkType" AS ENUM ('PACKAGE', 'TEST', 'CATEGORY', 'PACKAGES', 'URL', 'NONE');

CREATE TABLE "health_banners" (
    "id" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "linkType" "HealthBannerLinkType" NOT NULL DEFAULT 'NONE',
    "linkValue" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "cityIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "health_banners_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "health_banners_dates_check" CHECK ("endDate" >= "startDate")
);

CREATE INDEX "health_banners_isActive_startDate_endDate_idx" ON "health_banners"("isActive", "startDate", "endDate");
