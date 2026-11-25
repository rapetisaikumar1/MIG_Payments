process.env.DATABASE_URL =
  process.env.DATABASE_URL_TEST || "postgresql://mig:mig@127.0.0.1:5432/mig_payments_test";
process.env.AUTH_SECRET = "test-secret-please-use-32-characters";
process.env.APP_TIMEZONE = "America/Toronto";
process.env.SESSION_HOURS = "12";
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = "";
process.env.GOOGLE_SPREADSHEET_ID = "";
process.env.GOOGLE_DRIVE_FOLDER_ID = "";
process.env.SHOW_DEMO_HINTS = "false";
process.env.ALLOW_MANAGER_SELF_VERIFICATION = "false";
process.env.PROOF_STORAGE_DIR = "/tmp/mig-payments-proofs-test";
