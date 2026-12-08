-- CreateEnum
CREATE TYPE "LabFeeType" AS ENUM ('PERCENT', 'FLAT');

-- CreateEnum
CREATE TYPE "LabLedgerEntryType" AS ENUM ('ORDER', 'ORDER_REVERSAL', 'PAYOUT_TO_LAB', 'PAYMENT_FROM_LAB', 'ADJUSTMENT');

-- AlterTable
ALTER TABLE "labs" ADD COLUMN     "platformFeeType" "LabFeeType" NOT NULL DEFAULT 'PERCENT',
ADD COLUMN     "platformFeeValue" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "lab_item_fees" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "itemType" "CartItemType" NOT NULL,
    "itemId" TEXT NOT NULL,
    "feeType" "LabFeeType" NOT NULL,
    "feeValue" DECIMAL(10,2) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lab_item_fees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_ledger_entries" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "type" "LabLedgerEntryType" NOT NULL,
    "orderId" TEXT,
    "amountPaise" INTEGER NOT NULL,
    "testsPaise" INTEGER,
    "feePaise" INTEGER,
    "extrasPaise" INTEGER,
    "refundCutPaise" INTEGER,
    "labEarningPaise" INTEGER,
    "heldByLabPaise" INTEGER,
    "breakdown" JSONB,
    "utr" TEXT,
    "note" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_settlement_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lab_settlement_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lab_item_fees_labId_itemType_itemId_key" ON "lab_item_fees"("labId", "itemType", "itemId");

-- CreateIndex
CREATE INDEX "lab_ledger_entries_labId_createdAt_idx" ON "lab_ledger_entries"("labId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "lab_ledger_entries_orderId_type_key" ON "lab_ledger_entries"("orderId", "type");

-- AddForeignKey
ALTER TABLE "lab_item_fees" ADD CONSTRAINT "lab_item_fees_labId_fkey" FOREIGN KEY ("labId") REFERENCES "labs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_ledger_entries" ADD CONSTRAINT "lab_ledger_entries_labId_fkey" FOREIGN KEY ("labId") REFERENCES "labs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_ledger_entries" ADD CONSTRAINT "lab_ledger_entries_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Bookings placed from now on count; older ones are never billed.
INSERT INTO "lab_settlement_settings" ("id", "startsAt", "updatedAt") VALUES ('default', NOW(), NOW()) ON CONFLICT ("id") DO NOTHING;
