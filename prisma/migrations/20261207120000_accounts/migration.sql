-- "Payment methods" become "Accounts" (the accounts payments are received into). Only the
-- wording in the app changes: the table, its columns, the permission id
-- ("payment_method:manage") and the API paths keep their names.
--
-- Each account gets a currency: the 3-letter code of a "PaymentCurrency" (plain text, like
-- "ActualPayment"."currency", so turning a currency off never rewrites an account). The app
-- requires it for every account; the column is nullable only at the database level.
--
-- Then every configured account is removed: the old payment methods (EFT, Wire, ...) are not
-- accounts, and the real accounts are added in the app with their currencies.
--
-- History is NOT touched: "Instalment"."method" and "ActualPayment"."method" are plain text
-- holding the name each payment / entry was saved with (no foreign key), so every past
-- payment and entry keeps its name. No other table, column or row changes here.

-- AlterTable
ALTER TABLE "PaymentMethod" ADD COLUMN "currency" TEXT;

-- ---------------------------------------------------------------------------
-- Hand-written below this line (Prisma does not model CHECK constraints or data changes).
-- ---------------------------------------------------------------------------

ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_currency_check"
  CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z]{3}$');

-- Remove every configured account (the former payment methods).
DELETE FROM "PaymentMethod";
