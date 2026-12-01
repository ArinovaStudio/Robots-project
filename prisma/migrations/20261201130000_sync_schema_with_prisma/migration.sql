-- Brings the migration history up to date with schema.prisma. Upstream applies
-- these changes with `prisma db push`, so they had no migration. Additive only.

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'MORE_INFO_REQUIRED');

-- CreateEnum
CREATE TYPE "PostVisibility" AS ENUM ('ANYONE', 'CONNECTIONS');

-- CreateEnum
CREATE TYPE "CommentAccess" AS ENUM ('ANYONE', 'CONNECTIONS');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('NEW_MESSAGE', 'CONNECTION_REQUEST', 'CONNECTION_ACCEPTED', 'POST_LIKE', 'NEW_COMMENT', 'SYSTEM', 'MENTION', 'NETWORK_ACTIVITY', 'INVESTOR_OFFER');

-- CreateEnum
CREATE TYPE "CollabStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "InfoRequestStatus" AS ENUM ('PENDING', 'ANSWERED');

-- CreateEnum
CREATE TYPE "InfoRequestType" AS ENUM ('INVESTMENT_OFFER', 'PITCH_REQUEST', 'INVESTOR_COLLABORATION', 'BUSINESS_COLLABORATION');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReactionType" ADD VALUE 'CELEBRATE';
ALTER TYPE "ReactionType" ADD VALUE 'SUPPORT';
ALTER TYPE "ReactionType" ADD VALUE 'LOVE';
ALTER TYPE "ReactionType" ADD VALUE 'INSIGHTFUL';
ALTER TYPE "ReactionType" ADD VALUE 'FUNNY';

-- AlterTable
ALTER TABLE "CompanyProfile" ADD COLUMN     "bannerUrl" TEXT;

-- AlterTable
ALTER TABLE "InvestorProfile" ADD COLUMN     "bannerUrl" TEXT,
ADD COLUMN     "openTo" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "commentAccess" "CommentAccess" NOT NULL DEFAULT 'ANYONE',
ADD COLUMN     "repostOfId" TEXT,
ADD COLUMN     "visibility" "PostVisibility" NOT NULL DEFAULT 'ANYONE';

-- AlterTable
ALTER TABLE "PostReaction" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "notificationsSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED';

-- CreateTable
CREATE TABLE "VerificationApplication" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "dob" TEXT,
    "location" TEXT,
    "reason" TEXT NOT NULL,
    "accountUsage" TEXT NOT NULL,
    "accountType" TEXT NOT NULL,
    "additionalInfo" TEXT,
    "socialLinks" TEXT[],
    "idDocumentUrl" TEXT NOT NULL,
    "idDocumentName" TEXT NOT NULL,
    "supportingDocUrl" TEXT,
    "supportingDocName" TEXT,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "rejectionReason" TEXT,
    "infoRequestMessage" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationHistory" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previousStatus" "VerificationStatus",
    "newStatus" "VerificationStatus" NOT NULL,
    "message" TEXT,
    "performedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationAdminNote" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationAdminNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostEvent" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "location" TEXT,
    "link" TEXT,

    CONSTRAINT "PostEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HiddenPost" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HiddenPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HiddenCompany" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "companyUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HiddenCompany_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyReport" (
    "id" TEXT NOT NULL,
    "companyUserId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" "ReportReason" NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actorId" TEXT,
    "type" "NotificationType" NOT NULL,
    "content" TEXT NOT NULL,
    "link" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollaborationRequest" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "status" "CollabStatus" NOT NULL DEFAULT 'OPEN',
    "tags" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollaborationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostBusinessIntent" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "isBusinessIntent" BOOLEAN NOT NULL DEFAULT false,
    "intentType" TEXT,
    "category" TEXT,
    "services" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "industry" TEXT,
    "confidence" DOUBLE PRECISION,
    "rawAnalysis" JSONB,
    "embedding" vector(768),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PostBusinessIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceCollaboration" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "expectations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "offerings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "contributionDesc" TEXT,
    "resourcesAvailable" TEXT,
    "expertiseCapabilities" TEXT,
    "existingAssets" TEXT,
    "overview" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceCollaboration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PitchRequest" (
    "id" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "investorId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "problemStatement" TEXT NOT NULL,
    "proposedSolution" TEXT NOT NULL,
    "fundingRequirement" TEXT NOT NULL,
    "equityOffered" TEXT,
    "message" TEXT NOT NULL,
    "pitchDeckUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PitchRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserBlock" (
    "id" TEXT NOT NULL,
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HiddenInvestor" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "investorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HiddenInvestor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestorReport" (
    "id" TEXT NOT NULL,
    "investorUserId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reason" "ReportReason" NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestorReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestorCollaboration" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "collaboratorId" TEXT NOT NULL,
    "collaborationType" TEXT NOT NULL,
    "dealStage" TEXT NOT NULL,
    "targetCompany" TEXT NOT NULL,
    "proposedAmount" TEXT NOT NULL,
    "participation" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "pitchDeckUrl" TEXT,
    "businessPlanUrl" TEXT,
    "financialsUrl" TEXT,
    "otherDocumentsUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestorCollaboration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InfoRequest" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestType" "InfoRequestType" NOT NULL,
    "roundNumber" INTEGER NOT NULL DEFAULT 1,
    "askedById" TEXT NOT NULL,
    "answeringUserId" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "answers" JSONB,
    "status" "InfoRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "answeredAt" TIMESTAMP(3),

    CONSTRAINT "InfoRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestAttempt" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VerificationApplication_userId_key" ON "VerificationApplication"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PostEvent_postId_key" ON "PostEvent"("postId");

-- CreateIndex
CREATE UNIQUE INDEX "HiddenPost_userId_postId_key" ON "HiddenPost"("userId", "postId");

-- CreateIndex
CREATE UNIQUE INDEX "HiddenCompany_userId_companyUserId_key" ON "HiddenCompany"("userId", "companyUserId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyReport_companyUserId_userId_key" ON "CompanyReport"("companyUserId", "userId");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PostBusinessIntent_postId_key" ON "PostBusinessIntent"("postId");

-- CreateIndex
CREATE INDEX "PostBusinessIntent_authorId_idx" ON "PostBusinessIntent"("authorId");

-- CreateIndex
CREATE INDEX "PostBusinessIntent_intentType_idx" ON "PostBusinessIntent"("intentType");

-- CreateIndex
CREATE INDEX "PostBusinessIntent_status_idx" ON "PostBusinessIntent"("status");

-- CreateIndex
CREATE INDEX "MarketplaceCollaboration_requesterId_idx" ON "MarketplaceCollaboration"("requesterId");

-- CreateIndex
CREATE INDEX "MarketplaceCollaboration_recipientId_idx" ON "MarketplaceCollaboration"("recipientId");

-- CreateIndex
CREATE INDEX "MarketplaceCollaboration_status_idx" ON "MarketplaceCollaboration"("status");

-- CreateIndex
CREATE INDEX "PitchRequest_investorId_createdAt_idx" ON "PitchRequest"("investorId", "createdAt");

-- CreateIndex
CREATE INDEX "PitchRequest_senderId_investorId_status_idx" ON "PitchRequest"("senderId", "investorId", "status");

-- CreateIndex
CREATE INDEX "UserBlock_blockedId_idx" ON "UserBlock"("blockedId");

-- CreateIndex
CREATE UNIQUE INDEX "UserBlock_blockerId_blockedId_key" ON "UserBlock"("blockerId", "blockedId");

-- CreateIndex
CREATE UNIQUE INDEX "HiddenInvestor_userId_investorUserId_key" ON "HiddenInvestor"("userId", "investorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "InvestorReport_investorUserId_reporterId_key" ON "InvestorReport"("investorUserId", "reporterId");

-- CreateIndex
CREATE INDEX "InvestorCollaboration_requesterId_idx" ON "InvestorCollaboration"("requesterId");

-- CreateIndex
CREATE INDEX "InvestorCollaboration_collaboratorId_idx" ON "InvestorCollaboration"("collaboratorId");

-- CreateIndex
CREATE INDEX "InvestorCollaboration_status_idx" ON "InvestorCollaboration"("status");

-- CreateIndex
CREATE INDEX "InfoRequest_requestType_requestId_roundNumber_idx" ON "InfoRequest"("requestType", "requestId", "roundNumber");

-- CreateIndex
CREATE INDEX "InfoRequest_askedById_idx" ON "InfoRequest"("askedById");

-- CreateIndex
CREATE INDEX "InfoRequest_answeringUserId_idx" ON "InfoRequest"("answeringUserId");

-- CreateIndex
CREATE INDEX "InfoRequest_status_idx" ON "InfoRequest"("status");

-- CreateIndex
CREATE UNIQUE INDEX "InfoRequest_requestType_requestId_roundNumber_key" ON "InfoRequest"("requestType", "requestId", "roundNumber");

-- CreateIndex
CREATE INDEX "RequestAttempt_kind_senderId_recipientId_createdAt_idx" ON "RequestAttempt"("kind", "senderId", "recipientId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RequestAttempt_kind_requestId_key" ON "RequestAttempt"("kind", "requestId");

-- CreateIndex
CREATE INDEX "Post_repostOfId_idx" ON "Post"("repostOfId");

-- CreateIndex
CREATE INDEX "PostReaction_postId_type_createdAt_idx" ON "PostReaction"("postId", "type", "createdAt");

-- AddForeignKey
ALTER TABLE "VerificationApplication" ADD CONSTRAINT "VerificationApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationHistory" ADD CONSTRAINT "VerificationHistory_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "VerificationApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationAdminNote" ADD CONSTRAINT "VerificationAdminNote_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "VerificationApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_repostOfId_fkey" FOREIGN KEY ("repostOfId") REFERENCES "Post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostEvent" ADD CONSTRAINT "PostEvent_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiddenPost" ADD CONSTRAINT "HiddenPost_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiddenPost" ADD CONSTRAINT "HiddenPost_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiddenCompany" ADD CONSTRAINT "HiddenCompany_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiddenCompany" ADD CONSTRAINT "HiddenCompany_companyUserId_fkey" FOREIGN KEY ("companyUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyReport" ADD CONSTRAINT "CompanyReport_companyUserId_fkey" FOREIGN KEY ("companyUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyReport" ADD CONSTRAINT "CompanyReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollaborationRequest" ADD CONSTRAINT "CollaborationRequest_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostBusinessIntent" ADD CONSTRAINT "PostBusinessIntent_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostBusinessIntent" ADD CONSTRAINT "PostBusinessIntent_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceCollaboration" ADD CONSTRAINT "MarketplaceCollaboration_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceCollaboration" ADD CONSTRAINT "MarketplaceCollaboration_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PitchRequest" ADD CONSTRAINT "PitchRequest_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PitchRequest" ADD CONSTRAINT "PitchRequest_investorId_fkey" FOREIGN KEY ("investorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiddenInvestor" ADD CONSTRAINT "HiddenInvestor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiddenInvestor" ADD CONSTRAINT "HiddenInvestor_investorUserId_fkey" FOREIGN KEY ("investorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestorReport" ADD CONSTRAINT "InvestorReport_investorUserId_fkey" FOREIGN KEY ("investorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestorReport" ADD CONSTRAINT "InvestorReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestorCollaboration" ADD CONSTRAINT "InvestorCollaboration_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestorCollaboration" ADD CONSTRAINT "InvestorCollaboration_collaboratorId_fkey" FOREIGN KEY ("collaboratorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InfoRequest" ADD CONSTRAINT "InfoRequest_askedById_fkey" FOREIGN KEY ("askedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InfoRequest" ADD CONSTRAINT "InfoRequest_answeringUserId_fkey" FOREIGN KEY ("answeringUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestAttempt" ADD CONSTRAINT "RequestAttempt_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestAttempt" ADD CONSTRAINT "RequestAttempt_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

