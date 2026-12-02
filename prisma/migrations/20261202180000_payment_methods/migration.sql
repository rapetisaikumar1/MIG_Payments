-- Payment methods become rows managed in the app (permission "payment_method:manage")
-- instead of a fixed list in code.
--
-- "Instalment"."method" stays a free text column and is not touched here: every payment
-- keeps the text it was saved with, whatever later happens to the method list.
--
-- No role is granted the new permission here. Super Admin gets it automatically (computed
-- in src/lib/permissions.ts); the Admin system role does not hold the other admin-level
-- permissions (user:manage, role:manage), so a Super Admin grants it in the role editor
-- if wanted.

-- CreateTable
CREATE TABLE "PaymentMethod" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethod_name_key" ON "PaymentMethod"("name");

-- CreateIndex
CREATE INDEX "PaymentMethod_active_sortOrder_idx" ON "PaymentMethod"("active", "sortOrder");

-- ---------------------------------------------------------------------------
-- Hand-written below this line (Prisma does not model expression indexes, CHECK
-- constraints or RLS, and `migrate diff` ignores them).
-- ---------------------------------------------------------------------------

-- Names are unique regardless of case, never blank, and fit the 40 characters that
-- "Instalment"."method" has always accepted.
CREATE UNIQUE INDEX "PaymentMethod_name_lower_key" ON "PaymentMethod"(lower("name"));
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_name_check"
  CHECK (length(btrim("name")) > 0 AND char_length("name") <= 40);

-- The list the app used before, in the same order. Fixed ids keep this repeatable.
INSERT INTO "PaymentMethod" ("id", "name", "active", "sortOrder", "createdAt", "updatedAt") VALUES
  ('pm_eft',           'EFT',           true, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm_wire',          'Wire',          true, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm_cheque',        'Cheque',        true, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm_bank_transfer', 'Bank transfer', true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm_interac',       'Interac',       true, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm_cash',          'Cash',          true, 60, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm_other',         'Other',         true, 70, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- Supabase Data API lock-out, same model as 20261130143614_supabase_hardening and
-- 20261130231500_rbac_roles: RLS with no policies, and no privileges for anon/authenticated.
-- The app connects through Prisma as the table owner, which bypasses RLS.
ALTER TABLE "PaymentMethod" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "PaymentMethod" FROM anon, authenticated';
  END IF;
END
$$;
