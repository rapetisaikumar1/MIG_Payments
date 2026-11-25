import { execSync } from "node:child_process";

export default function setup() {
  const databaseUrl = "postgresql://mig:mig@127.0.0.1:5432/mig_payments_test";
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}
