-- Payment receipts: one numbered receipt per payment received, sent to the patient by email / SMS / WhatsApp.

-- CreateEnum
CREATE TYPE "ReceiptPaymentKind" AS ENUM ('WALLET', 'ONLINE', 'COLLECTION');
CREATE TYPE "ReceiptPaymentMode" AS ENUM ('WALLET', 'ONLINE', 'CASH', 'UPI');
CREATE TYPE "ReceiptChannel" AS ENUM ('WHATSAPP', 'SMS', 'EMAIL');
CREATE TYPE "ReceiptDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "site_settings" ADD COLUMN     "emailReceiptEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "smsReceiptEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "whatsappAccessToken" TEXT,
ADD COLUMN     "whatsappPhoneNumberId" TEXT,
ADD COLUMN     "whatsappReceiptEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "whatsappReceiptTemplate" TEXT NOT NULL DEFAULT 'payment_receipt',
ADD COLUMN     "whatsappTemplateLanguage" TEXT NOT NULL DEFAULT 'en';

-- Receipt numbers MDR-000001, MDR-000002, ...
CREATE SEQUENCE "payment_receipt_number_seq";

-- CreateTable
CREATE TABLE "payment_receipts" (
    "id" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL DEFAULT ('MDR-'::text || lpad((nextval('payment_receipt_number_seq'::regclass))::text, 6, '0'::text)),
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "ReceiptPaymentKind" NOT NULL,
    "mode" "ReceiptPaymentMode" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reference" TEXT,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_deliveries" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "channel" "ReceiptChannel" NOT NULL,
    "to" TEXT NOT NULL,
    "status" "ReceiptDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "messageId" TEXT,
    "sentBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "receipt_deliveries_pkey" PRIMARY KEY ("id")
);

ALTER SEQUENCE "payment_receipt_number_seq" OWNED BY "payment_receipts"."receiptNumber";

-- CreateIndex
CREATE UNIQUE INDEX "payment_receipts_receiptNumber_key" ON "payment_receipts"("receiptNumber");
CREATE INDEX "payment_receipts_userId_paidAt_idx" ON "payment_receipts"("userId", "paidAt");
CREATE UNIQUE INDEX "payment_receipts_orderId_kind_key" ON "payment_receipts"("orderId", "kind");
CREATE INDEX "receipt_deliveries_receiptId_createdAt_idx" ON "receipt_deliveries"("receiptId", "createdAt");

-- AddForeignKey
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_deliveries" ADD CONSTRAINT "receipt_deliveries_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "payment_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: a receipt for every payment already received, numbered in the order the money came in. Nothing is sent
-- to patients for these. The same rules as paymentsFromOrder() in src/receipts/receipt-data.ts.
INSERT INTO "payment_receipts" ("id", "orderId", "userId", "kind", "mode", "amount", "reference", "paidAt")
SELECT 'bf_' || md5(p."orderId" || p."kind"), p."orderId", p."userId", p."kind"::"ReceiptPaymentKind", p."mode"::"ReceiptPaymentMode", p."amount", p."reference", p."paidAt"
FROM (
    SELECT o."id" AS "orderId", o."userId", 'WALLET' AS "kind", 'WALLET' AS "mode", o."walletAmountUsed" AS "amount", NULL::text AS "reference", o."createdAt" AS "paidAt"
    FROM "orders" o
    WHERE o."walletAmountUsed" > 0 AND o."status" <> 'PENDING_PAYMENT'
    UNION ALL
    SELECT o."id", o."userId", 'ONLINE', 'ONLINE', o."total" - o."addOnTotal", o."razorpayPaymentId", o."createdAt"
    FROM "orders" o
    WHERE o."paymentMethod" = 'ONLINE' AND o."razorpayPaymentId" IS NOT NULL AND o."total" - o."addOnTotal" > 0
    UNION ALL
    SELECT o."id", o."userId", 'COLLECTION', o."collectionPaymentMode"::text, o."collectedAmount", NULL::text, COALESCE(o."collectedAt", o."updatedAt")
    FROM "orders" o
    WHERE o."collectedAmount" > 0 AND o."collectionPaymentMode" IS NOT NULL
) p
ORDER BY p."paidAt", p."orderId", p."kind";
