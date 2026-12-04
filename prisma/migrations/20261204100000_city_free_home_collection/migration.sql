-- Cities where home collection is always free (no distance charge). Kanpur starts with it on.
ALTER TABLE "City" ADD COLUMN "freeHomeCollection" BOOLEAN NOT NULL DEFAULT false;
UPDATE "City" SET "freeHomeCollection" = true WHERE lower("name") = 'kanpur';
