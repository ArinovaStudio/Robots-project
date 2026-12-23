ALTER TABLE "CompanyProfile"
ADD COLUMN "domain" TEXT,
ADD COLUMN "contactPhone" TEXT,
ADD COLUMN "contactAddress" TEXT,
ADD COLUMN "source" TEXT,
ADD COLUMN "importedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "CompanyProfile_domain_key" ON "CompanyProfile"("domain");
