process.env.DATABASE_URL =
  process.env.DATABASE_URL_TEST || "postgresql://postgres:postgres@127.0.0.1:56322/mig_payments_test";
process.env.AUTH_SECRET = "test-secret-please-use-32-characters";
process.env.APP_TIMEZONE = "America/Toronto";
process.env.SESSION_HOURS = "12";
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = "";
process.env.GOOGLE_SPREADSHEET_ID = "";
process.env.GOOGLE_DRIVE_FOLDER_ID = "";
process.env.SHOW_DEMO_HINTS = "false";
process.env.ALLOW_MANAGER_SELF_VERIFICATION = "false";
// Pin the backend: Prisma loads .env at runtime, which must not switch tests to Supabase Storage.
process.env.PROOF_STORAGE = "local";
process.env.PROOF_STORAGE_DIR = "/tmp/mig-payments-proofs-test";
