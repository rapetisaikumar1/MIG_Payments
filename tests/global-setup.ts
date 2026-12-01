import { execSync } from "node:child_process";
import { assertLocalTestDatabase } from "./local-only";

export default function setup() {
  // Tests TRUNCATE every table. Only ever point this at a disposable database.
  const databaseUrl =
    process.env.DATABASE_URL_TEST || "postgresql://postgres:postgres@127.0.0.1:56322/mig_payments_test";
  assertLocalTestDatabase(databaseUrl);
  // Prisma migrations use DIRECT_URL when the schema declares one, so override both
  // to keep `migrate deploy` from ever reaching the database configured in .env.
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: databaseUrl, DIRECT_URL: databaseUrl },
  });
}
