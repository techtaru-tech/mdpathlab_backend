-- A doctor / clinic applies to a lab, which then manages them.
ALTER TABLE "referral_partners" ADD COLUMN "labId" TEXT;
CREATE INDEX "referral_partners_labId_status_idx" ON "referral_partners"("labId", "status");
ALTER TABLE "referral_partners" ADD CONSTRAINT "referral_partners_labId_fkey" FOREIGN KEY ("labId") REFERENCES "labs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- A lab reviewing its own doctors / clinics appears in their history as LAB.
ALTER TYPE "PartnerActorType" ADD VALUE 'LAB';
