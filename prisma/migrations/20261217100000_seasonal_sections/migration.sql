-- Seasonal packages: the titled package row at the top of the customer app's Home.
CREATE TABLE "seasonal_sections" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "cityIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seasonal_sections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "seasonal_sections_dates_check" CHECK ("endDate" >= "startDate")
);

CREATE TABLE "seasonal_section_items" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "cardTitle" TEXT,
    "imageUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "seasonal_section_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "seasonal_sections_isActive_startDate_endDate_idx" ON "seasonal_sections"("isActive", "startDate", "endDate");
CREATE UNIQUE INDEX "seasonal_section_items_sectionId_packageId_key" ON "seasonal_section_items"("sectionId", "packageId");

ALTER TABLE "seasonal_section_items" ADD CONSTRAINT "seasonal_section_items_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "seasonal_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seasonal_section_items" ADD CONSTRAINT "seasonal_section_items_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
