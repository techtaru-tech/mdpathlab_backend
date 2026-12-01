-- A partner lab's own walk-in collection centre: centre-visit bookings there go to that lab.
ALTER TABLE "collection_centers" ADD COLUMN "labId" TEXT;
CREATE UNIQUE INDEX "collection_centers_labId_key" ON "collection_centers"("labId");
ALTER TABLE "collection_centers" ADD CONSTRAINT "collection_centers_labId_fkey" FOREIGN KEY ("labId") REFERENCES "labs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
