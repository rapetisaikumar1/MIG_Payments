-- A consultant's contract currency (and its plans' currency) comes from the managed
-- Currencies list ("PaymentCurrency") instead of the fixed "Currency" enum (USD, CAD).
--
-- "Consultant"."currency" and "PaymentPlan"."currency" become plain text holding a 3-letter
-- code, like "ActualPayment"."currency" and "PaymentMethod"."currency" (no foreign key, so
-- turning a currency off never rewrites a consultant or plan). Which codes may be chosen is
-- checked by the app (an active currency from the list).
--
-- Existing values are kept exactly: the USING cast turns 'USD' / 'CAD' into the same text.
-- No row is rewritten in content, no column is added or dropped, and both columns stay
-- NOT NULL with no default (as before). Neither column has an index. All calculations are
-- unchanged: amounts are still totalled per currency code, never across codes.

-- AlterTable
ALTER TABLE "Consultant" ALTER COLUMN "currency" SET DATA TYPE TEXT USING "currency"::text;

-- AlterTable
ALTER TABLE "PaymentPlan" ALTER COLUMN "currency" SET DATA TYPE TEXT USING "currency"::text;

-- DropEnum (nothing else uses it)
DROP TYPE "Currency";

-- ---------------------------------------------------------------------------
-- Hand-written below this line (Prisma does not model CHECK constraints).
-- ---------------------------------------------------------------------------

ALTER TABLE "Consultant" ADD CONSTRAINT "Consultant_currency_check"
  CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "PaymentPlan" ADD CONSTRAINT "PaymentPlan_currency_check"
  CHECK ("currency" ~ '^[A-Z]{3}$');
