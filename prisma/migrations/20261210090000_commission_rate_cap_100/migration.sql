-- Commission rates may now go up to 100% (the API allows it since 19a5e9a); the old CHECKs still stopped at 50%,
-- so the commission sweeper failed on any MOU line above 50%.
ALTER TABLE "commission_rates" DROP CONSTRAINT IF EXISTS "commission_rates_range_check";
ALTER TABLE "commission_rates" ADD CONSTRAINT "commission_rates_range_check" CHECK ("ratePercent" >= 0 AND "ratePercent" <= 100);
ALTER TABLE "order_item_commission_rates" DROP CONSTRAINT IF EXISTS "order_item_commission_rates_range_check";
ALTER TABLE "order_item_commission_rates" ADD CONSTRAINT "order_item_commission_rates_range_check" CHECK ("ratePercent" >= 0 AND "ratePercent" <= 100);
