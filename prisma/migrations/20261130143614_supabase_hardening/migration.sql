-- DropIndex
DROP INDEX "Instalment_verificationStatus_idx";

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "AuditLog_actorId_idx" ON "AuditLog"("actorId");

-- CreateIndex
CREATE INDEX "Instalment_verificationStatus_recordedAt_idx" ON "Instalment"("verificationStatus", "recordedAt");

-- CreateIndex
CREATE INDEX "Instalment_recordedById_idx" ON "Instalment"("recordedById");

-- CreateIndex
CREATE INDEX "Instalment_verifiedById_idx" ON "Instalment"("verifiedById");

-- CreateIndex
CREATE INDEX "PaymentPlan_closedById_idx" ON "PaymentPlan"("closedById");

-- CreateIndex
CREATE INDEX "PaymentProof_uploadedById_idx" ON "PaymentProof"("uploadedById");

-- CreateIndex
CREATE INDEX "User_invitedById_idx" ON "User"("invitedById");

-- ---------------------------------------------------------------------------
-- Hand-written below this line (Prisma does not model CHECK constraints or RLS,
-- and `prisma migrate diff` / `migrate dev` ignore both, so they are not dropped).
-- ---------------------------------------------------------------------------

-- CHECK constraints for invariants the application already enforces.
-- Added NOT VALID, then validated, so existing rows are checked explicitly and the
-- migration fails loudly (rolling back) instead of silently accepting bad data.
ALTER TABLE "Instalment" ADD CONSTRAINT "Instalment_amountReceivedCents_check" CHECK ("amountReceivedCents" >= 0) NOT VALID;
ALTER TABLE "Instalment" ADD CONSTRAINT "Instalment_amountDueCents_check" CHECK ("amountDueCents" >= 0) NOT VALID;
ALTER TABLE "Instalment" ADD CONSTRAINT "Instalment_sequence_check" CHECK ("sequence" >= 1) NOT VALID;
ALTER TABLE "PaymentPlan" ADD CONSTRAINT "PaymentPlan_totalAmountCents_check" CHECK ("totalAmountCents" >= 0) NOT VALID;
ALTER TABLE "PaymentProof" ADD CONSTRAINT "PaymentProof_sizeBytes_check" CHECK ("sizeBytes" > 0) NOT VALID;

ALTER TABLE "Instalment" VALIDATE CONSTRAINT "Instalment_amountReceivedCents_check";
ALTER TABLE "Instalment" VALIDATE CONSTRAINT "Instalment_amountDueCents_check";
ALTER TABLE "Instalment" VALIDATE CONSTRAINT "Instalment_sequence_check";
ALTER TABLE "PaymentPlan" VALIDATE CONSTRAINT "PaymentPlan_totalAmountCents_check";
ALTER TABLE "PaymentProof" VALIDATE CONSTRAINT "PaymentProof_sizeBytes_check";

-- Row Level Security with no policies: deny-all for Supabase's Data API roles
-- (anon, authenticated). The app connects through Prisma as the table owner,
-- which is not subject to RLS, so application behaviour is unchanged.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Consultant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Instalment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentProof" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SyncJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SyncState" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LoginAttempt" ENABLE ROW LEVEL SECURITY;
-- _prisma_migrations does not exist in Prisma's shadow database (migrate dev),
-- so only touch it when present.
DO $$
BEGIN
  IF to_regclass('public."_prisma_migrations"') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY';
  END IF;
END
$$;

-- Remove Supabase's default grants to the Data API roles. Guarded so this
-- migration also applies on plain PostgreSQL where these roles do not exist.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated';
  END IF;
END
$$;
