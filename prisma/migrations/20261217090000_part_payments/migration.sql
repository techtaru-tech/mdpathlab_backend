-- Part payments at the centre: a booking can be paid in instalments (e.g. half now, half when the report is ready).
-- Each instalment is a PaymentReceipt of kind PART; WALLET / ONLINE / COLLECTION stay one per booking.
ALTER TYPE "ReceiptPaymentKind" ADD VALUE 'PART';

DROP INDEX "payment_receipts_orderId_kind_key";
-- Listed by the old values: a value added by ALTER TYPE can't be used in the same transaction.
CREATE UNIQUE INDEX "payment_receipts_orderId_kind_key" ON "payment_receipts"("orderId", "kind")
  WHERE "kind" IN ('WALLET', 'ONLINE', 'COLLECTION');
CREATE INDEX "payment_receipts_orderId_idx" ON "payment_receipts"("orderId");
