CREATE TABLE "CompanyImportLog" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL,
    "issueCount" INTEGER NOT NULL,
    "createdCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyImportLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CompanyImportLog_createdAt_idx" ON "CompanyImportLog"("createdAt");
