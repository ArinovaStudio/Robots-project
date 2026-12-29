CREATE TABLE "ScraperSetting" (
    "provider" TEXT NOT NULL,
    "apiKey" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ScraperSetting_pkey" PRIMARY KEY ("provider")
);

CREATE TABLE "ScrapeRun" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "queries" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "step" TEXT NOT NULL DEFAULT 'Starting',
    "companies" INTEGER NOT NULL DEFAULT 0,
    "csv" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ScrapeRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ScrapeLog" (
    "id" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "runId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScrapeLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScrapeRun_createdAt_idx" ON "ScrapeRun"("createdAt");
CREATE INDEX "ScrapeLog_createdAt_idx" ON "ScrapeLog"("createdAt");
