-- Phlebotomist commission on the add-on tests they add at the patient's door.
ALTER TABLE "phlebotomists" ADD COLUMN "commissionPercent" DECIMAL(5,2);
ALTER TABLE "labs" ADD COLUMN "phleboCommissionPercent" DECIMAL(5,2);
ALTER TABLE "order_add_ons" ADD COLUMN "commissionPercent" DECIMAL(5,2);

CREATE TABLE "phlebo_commission_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "defaultPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "holdDays" INTEGER NOT NULL DEFAULT 7,
    "minWithdrawalRupees" INTEGER NOT NULL DEFAULT 100,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "phlebo_commission_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "phlebo_commission_entries" (
    "id" TEXT NOT NULL,
    "phlebotomistId" TEXT NOT NULL,
    "type" "CommissionEntryType" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "orderId" TEXT,
    "addOnId" TEXT,
    "withdrawalId" TEXT,
    "baseRupees" INTEGER,
    "ratePercent" DECIMAL(5,2),
    "breakdown" JSONB,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "phlebo_commission_entries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "phlebo_withdrawals" (
    "id" TEXT NOT NULL,
    "phlebotomistId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "status" "WithdrawalStatus" NOT NULL DEFAULT 'REQUESTED',
    "accountHolderName" TEXT NOT NULL,
    "accountNumberEnc" TEXT NOT NULL,
    "accountLast4" TEXT NOT NULL,
    "ifsc" TEXT NOT NULL,
    "utr" TEXT,
    "note" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "phlebo_withdrawals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "phlebo_bank_accounts" (
    "phlebotomistId" TEXT NOT NULL,
    "accountHolderName" TEXT NOT NULL,
    "accountNumberEnc" TEXT NOT NULL,
    "accountLast4" TEXT NOT NULL,
    "ifsc" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "phlebo_bank_accounts_pkey" PRIMARY KEY ("phlebotomistId")
);

CREATE UNIQUE INDEX "phlebo_commission_entries_addOnId_type_key" ON "phlebo_commission_entries"("addOnId", "type");
CREATE INDEX "phlebo_commission_entries_phlebotomistId_createdAt_idx" ON "phlebo_commission_entries"("phlebotomistId", "createdAt");
CREATE INDEX "phlebo_withdrawals_status_createdAt_idx" ON "phlebo_withdrawals"("status", "createdAt");
CREATE INDEX "phlebo_withdrawals_phlebotomistId_createdAt_idx" ON "phlebo_withdrawals"("phlebotomistId", "createdAt");
-- At most one withdrawal in progress per phlebotomist.
CREATE UNIQUE INDEX "phlebo_withdrawals_one_open" ON "phlebo_withdrawals"("phlebotomistId") WHERE "status" IN ('REQUESTED', 'APPROVED');

ALTER TABLE "phlebo_commission_entries" ADD CONSTRAINT "phlebo_commission_entries_phlebotomistId_fkey" FOREIGN KEY ("phlebotomistId") REFERENCES "phlebotomists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "phlebo_commission_entries" ADD CONSTRAINT "phlebo_commission_entries_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "phlebo_commission_entries" ADD CONSTRAINT "phlebo_commission_entries_withdrawalId_fkey" FOREIGN KEY ("withdrawalId") REFERENCES "phlebo_withdrawals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "phlebo_withdrawals" ADD CONSTRAINT "phlebo_withdrawals_phlebotomistId_fkey" FOREIGN KEY ("phlebotomistId") REFERENCES "phlebotomists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "phlebo_bank_accounts" ADD CONSTRAINT "phlebo_bank_accounts_phlebotomistId_fkey" FOREIGN KEY ("phlebotomistId") REFERENCES "phlebotomists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
