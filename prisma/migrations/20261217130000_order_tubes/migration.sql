-- Sample tubes per booking (one tube can serve several tests; a package needs several tubes) + tube master on tests/packages.
ALTER TABLE "parameters" ADD COLUMN "tubes" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "profiles" ADD COLUMN "tubes" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "packages" ADD COLUMN "tubes" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "order_items" ADD COLUMN "tubesSeededAt" TIMESTAMP(3);

CREATE TABLE "order_tubes" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "tubeType" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "label" TEXT,
    "collectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_tubes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "order_tubes_label_key" ON "order_tubes"("label");
CREATE INDEX "order_tubes_orderId_idx" ON "order_tubes"("orderId");
ALTER TABLE "order_tubes" ADD CONSTRAINT "order_tubes_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "order_tube_items" (
    "tubeId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    CONSTRAINT "order_tube_items_pkey" PRIMARY KEY ("tubeId","orderItemId")
);
CREATE INDEX "order_tube_items_orderItemId_idx" ON "order_tube_items"("orderItemId");
ALTER TABLE "order_tube_items" ADD CONSTRAINT "order_tube_items_tubeId_fkey" FOREIGN KEY ("tubeId") REFERENCES "order_tubes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_tube_items" ADD CONSTRAINT "order_tube_items_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Old per-test samples the phlebotomist filled in become one tube each (a repeated label keeps only its first use).
INSERT INTO "order_tubes" ("id", "orderId", "tubeType", "quantity", "label", "collectedAt", "createdAt")
SELECT 'ot' || s."id",
       i."orderId",
       COALESCE(NULLIF(TRIM(s."tubeType"), ''), 'Unknown'),
       GREATEST(COALESCE(NULLIF(regexp_replace(COALESCE(s."quantity", ''), '[^0-9]', '', 'g'), '')::INTEGER, 1), 1),
       CASE WHEN ROW_NUMBER() OVER (PARTITION BY NULLIF(TRIM(s."label"), '') ORDER BY s."id") = 1 THEN NULLIF(TRIM(s."label"), '') END,
       s."collectedAt",
       CURRENT_TIMESTAMP
FROM "order_samples" s
JOIN "order_items" i ON i."id" = s."orderItemId"
WHERE NULLIF(TRIM(s."tubeType"), '') IS NOT NULL OR NULLIF(TRIM(s."label"), '') IS NOT NULL OR s."collectedAt" IS NOT NULL;

INSERT INTO "order_tube_items" ("tubeId", "orderItemId")
SELECT 'ot' || s."id", s."orderItemId" FROM "order_samples" s WHERE EXISTS (SELECT 1 FROM "order_tubes" t WHERE t."id" = 'ot' || s."id");

UPDATE "order_items" i SET "tubesSeededAt" = CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "order_tube_items" ti WHERE ti."orderItemId" = i."id");
