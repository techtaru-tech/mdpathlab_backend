-- Seasonal cards get a second line; the app Home header gets an admin-set background (image + colours).
ALTER TABLE "seasonal_section_items" ADD COLUMN "cardSubtitle" TEXT;

CREATE TABLE "home_themes" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "backgroundImageUrl" TEXT,
    "gradient" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "textColor" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "cityIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "home_themes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "home_themes_dates_check" CHECK ("endDate" >= "startDate")
);

CREATE INDEX "home_themes_isActive_startDate_endDate_idx" ON "home_themes"("isActive", "startDate", "endDate");
