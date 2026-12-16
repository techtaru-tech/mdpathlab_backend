-- Admin can bold words (Ctrl+B) in test / parameter / package names and descriptions. The marked-up copy is kept
-- beside the plain field, which stays mark-free for the app, receipts, messages and search.
ALTER TABLE "profiles" ADD COLUMN "nameRich" TEXT, ADD COLUMN "shortDescriptionRich" TEXT;
ALTER TABLE "parameters" ADD COLUMN "nameRich" TEXT, ADD COLUMN "shortDescriptionRich" TEXT;
ALTER TABLE "packages" ADD COLUMN "nameRich" TEXT, ADD COLUMN "subtitleRich" TEXT;
