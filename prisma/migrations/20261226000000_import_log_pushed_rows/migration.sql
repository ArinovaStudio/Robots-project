ALTER TABLE "CompanyImportLog" ADD COLUMN "rows" JSONB[] DEFAULT ARRAY[]::JSONB[];

-- Remove entries from uploads that never pushed anything.
DELETE FROM "CompanyImportLog" WHERE "createdCount" = 0;
