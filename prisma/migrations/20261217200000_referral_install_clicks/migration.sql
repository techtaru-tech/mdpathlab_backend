CREATE TABLE "referral_install_clicks" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "ipHash" TEXT,
    "claimedAt" TIMESTAMP(3),
    "claimedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "referral_install_clicks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "referral_install_clicks_ipHash_platform_createdAt_idx" ON "referral_install_clicks"("ipHash", "platform", "createdAt");
