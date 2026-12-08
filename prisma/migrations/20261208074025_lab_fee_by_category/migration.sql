-- AlterTable
ALTER TABLE "labs" ADD COLUMN     "platformPackagePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "platformRoutinePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "platformSpecialPercent" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- Keep a % fee already set: it becomes all three category rates.
UPDATE "labs" SET "platformRoutinePercent" = LEAST("platformFeeValue", 100), "platformSpecialPercent" = LEAST("platformFeeValue", 100), "platformPackagePercent" = LEAST("platformFeeValue", 100) WHERE "platformFeeType" = 'PERCENT' AND "platformFeeValue" > 0;
