-- Actual payment entries: reference-only notes of what was actually paid for an instalment,
-- in any currency from a list managed in the app (permission "currency:manage").
--
-- STRICTLY reference data. Nothing in the app reads "ActualPayment" for an amount, total,
-- status, report, CSV export, Google Sheets sync or verification. Existing tables and data
-- are not touched: this migration only adds two tables.
--
-- "PaymentCurrency" is separate from the "Currency" enum (consultant and plan currency).
-- "ActualPayment"."currency" is plain text holding the code an entry was saved with, so
-- turning a currency off never changes past entries.
--
-- No role is granted the new permission here. Super Admin gets it automatically (computed
-- in src/lib/permissions.ts); a Super Admin grants it to other roles in the role editor.

-- CreateTable
CREATE TABLE "PaymentCurrency" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentCurrency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActualPayment" (
    "id" TEXT NOT NULL,
    "instalmentId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActualPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentCurrency_code_key" ON "PaymentCurrency"("code");

-- CreateIndex
CREATE INDEX "PaymentCurrency_active_sortOrder_idx" ON "PaymentCurrency"("active", "sortOrder");

-- CreateIndex
CREATE INDEX "ActualPayment_instalmentId_idx" ON "ActualPayment"("instalmentId");

-- AddForeignKey
ALTER TABLE "ActualPayment" ADD CONSTRAINT "ActualPayment_instalmentId_fkey" FOREIGN KEY ("instalmentId") REFERENCES "Instalment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written below this line (Prisma does not model CHECK constraints or RLS,
-- and `migrate diff` ignores them).
-- ---------------------------------------------------------------------------

-- Codes are three uppercase letters (ISO 4217 style); names are never blank and at most
-- 40 characters. The service trims and uppercases before saving.
ALTER TABLE "PaymentCurrency" ADD CONSTRAINT "PaymentCurrency_code_check"
  CHECK ("code" ~ '^[A-Z]{3}$');
ALTER TABLE "PaymentCurrency" ADD CONSTRAINT "PaymentCurrency_name_check"
  CHECK (length(btrim("name")) > 0 AND char_length("name") <= 40);

-- Entries hold a code in the same shape and a positive amount. DECIMAL(15,2) already caps
-- the amount at 9,999,999,999,999.99.
ALTER TABLE "ActualPayment" ADD CONSTRAINT "ActualPayment_currency_check"
  CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "ActualPayment" ADD CONSTRAINT "ActualPayment_amount_check"
  CHECK ("amount" > 0);
ALTER TABLE "ActualPayment" ADD CONSTRAINT "ActualPayment_position_check"
  CHECK ("position" >= 0);

-- The starting list. Fixed ids keep this repeatable.
INSERT INTO "PaymentCurrency" ("id", "code", "name", "active", "sortOrder", "createdAt", "updatedAt") VALUES
  ('cur_usd', 'USD', 'US dollar',       true, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('cur_cad', 'CAD', 'Canadian dollar', true, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('cur_inr', 'INR', 'Indian rupee',    true, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('cur_eur', 'EUR', 'Euro',            true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('cur_gbp', 'GBP', 'British pound',   true, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- Supabase Data API lock-out, same model as 20261130143614_supabase_hardening and
-- 20261202180000_payment_methods: RLS with no policies, and no privileges for
-- anon/authenticated. The app connects through Prisma as the table owner, which bypasses RLS.
ALTER TABLE "PaymentCurrency" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ActualPayment" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "PaymentCurrency" FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON TABLE "ActualPayment" FROM anon, authenticated';
  END IF;
END
$$;
