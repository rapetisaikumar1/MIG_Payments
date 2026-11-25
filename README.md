# MiG Payments

Accounts workspace for MiG, a staffing and consulting firm. When a consultant lands a full-time job, the accounts team builds a repayment plan, records each instalment, and follows up on anything overdue. Amounts in USD and CAD are stored and totaled separately.

## Run locally in VS Code

Works on Windows and Mac. This project was built with Node.js 22 LTS.

1. Install [Node.js 22 LTS](https://nodejs.org/) (the `node` and `npm` commands must be on your PATH).
2. Install PostgreSQL 16, any one of these ways:
   - **Docker Compose** (from this folder): `docker compose up -d`
   - **Docker one-liner:** `docker run --name mig-payments-postgres -e POSTGRES_USER=mig -e POSTGRES_PASSWORD=mig -e POSTGRES_DB=mig_payments -p 5432:5432 -d postgres:16` then `docker exec mig-payments-postgres psql -U mig -d mig_payments -c "CREATE DATABASE mig_payments_test OWNER mig;"`
   - **Native:** [Postgres.app](https://postgresapp.com/) on Mac, or the [EDB installer](https://www.postgresql.org/download/windows/) on Windows. Create a user `mig` with password `mig`, or edit the database URLs in the next step to match your user.
3. Open the folder in VS Code. Accept the prompt to install the recommended Prisma, ESLint, and Prettier extensions.
4. Copy the env file and set the values you will actually use. The copied example is enough to boot on this machine when Postgres matches the URLs below. Change `AUTH_SECRET`, `CRON_SECRET`, and `ADMIN_PASSWORD` before anyone else can reach the app. Leave the three `GOOGLE_*` values empty to run with Sheets sync disabled.

```bash
cp .env.example .env
```

On Windows PowerShell: `Copy-Item .env.example .env`

| Variable | What to set |
| --- | --- |
| `DATABASE_URL` | `postgresql://mig:mig@127.0.0.1:5432/mig_payments` |
| `DATABASE_URL_TEST` | `postgresql://mig:mig@127.0.0.1:5432/mig_payments_test` (only needed for `npm test`) |
| `AUTH_SECRET` | A random string of at least 16 characters |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | The first admin created by the seed |
| `CRON_SECRET` | Any long random string if you will call the cron routes |
| `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SPREADSHEET_ID`, `GOOGLE_DRIVE_FOLDER_ID` | Leave blank unless you are wiring Google |

5. Create the databases if you did not use Docker Compose (Compose creates both):

```bash
createdb -U mig mig_payments
createdb -U mig mig_payments_test
```

6. Install, migrate, seed, and start:

```bash
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev
```

7. Open [http://127.0.0.1:43123](http://127.0.0.1:43123). After seeding, sign in as `admin@mig.example` / `Admin12345!` unless you changed `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## What you can do

- Create a consultant profile: name, phone, email, and payment currency (USD or CAD).
- Build a payment plan from a total, a number of months, and a first due date. The generator splits the total evenly in cents and puts any remainder on the last instalment. Every row can be edited before it is saved, and managers can edit the schedule later.
- Record what was received: amount, date, method, reference, and notes. Status is calculated:
  - **Paid** when the amount received covers the amount due (even if it arrived late).
  - **Partial** when some money has arrived and the due date is today or still ahead.
  - **Missed** when the due date is in the past and the instalment is not fully paid.
  - **Pending** when nothing has arrived and the due date has not passed. Due today is still pending.
- Update a whole month from one list, without opening each consultant.
- Filter received payments and missed or overdue instalments by date range, status, currency, and consultant. Export the current filter to CSV.
- Mirror the database to Google Sheets and drop a daily workbook in Google Drive. The app keeps running if Google is not configured.

Sign-up is closed. An admin invites each person and sets a starting password.

## Roles

Enforced on the server, not only in the interface.

| | Admin | Accounts Manager | Accounts Staff | Viewer |
| --- | --- | --- | --- | --- |
| Invite people, change roles, deactivate accounts | Yes | | | |
| Create and edit consultants | Yes | Yes | | |
| Archive or restore a consultant | Yes | Yes | | |
| Create plans and edit totals, dates, and amounts | Yes | Yes | | |
| Delete a plan that has no receipts, or cancel one | Yes | Yes | | |
| Record payments, attach screenshots, and use the monthly quick update | Yes | Yes | Yes | |
| Confirm or reject a payment | Yes, including their own | Yes, except a payment they recorded | | |
| Close a plan early and write off the balance | Yes | Yes | | |
| Reopen a plan closed early | Yes | | | |
| View consultants, plans, the monthly list, and reports | Yes | Yes | Yes | Yes |
| Export CSV | Yes | Yes | Yes | Yes |
| Read the audit log | Yes | Yes | | |
| Run Google sync or a Drive backup | Yes | Yes | | |

The audit log records who changed a profile, plan, payment, or account, and what the payment fields were before and after. Confirmations, rejections, and screenshot uploads are logged too.

## Screenshots and verification

When someone records a payment, on the consultant page or the monthly list, they can attach one or more transaction screenshots. The form accepts a file picker, a drag-and-drop, and a paste from the clipboard (Ctrl+V or Cmd+V). PNG, JPG, WEBP, and PDF files are accepted, up to 8 MB each and 8 files per payment. Thumbnails open a larger preview.

Files are stored outside the public web root (`PROOF_STORAGE=local`, directory `PROOF_STORAGE_DIR` or `data/proofs`). They are served only from `/api/proofs/[id]` after a signed-in user with view access is checked. The storage helper is a small interface (`ProofStorage`) so another backend can replace the local disk.

If Google Drive is configured, each proof is also uploaded into a **Payment proofs** folder inside the backup folder. The Drive link is written on the Payments sheet tab, along with verification status, who recorded it, who verified it, and when.

Every receipt with an amount starts as **Pending verification**. An Accounts Manager or Admin reviews it, including the screenshot, and either confirms it or rejects it with a reason. Accounts Staff cannot confirm. A manager cannot confirm a payment they recorded themselves. An admin can confirm their own. Set `ALLOW_MANAGER_SELF_VERIFICATION=true` only if managers should be allowed to confirm their own receipts. Editing a confirmed or rejected payment, or changing its screenshots, sends it back to pending verification.

The Verify page lists the queue, with counts and filters. Reports, CSV export, and the spreadsheet show the verification status, the verifier, and the time. Received totals are split into confirmed and unverified for each currency. Unverified means pending or rejected. USD and CAD stay separate.

## Closing a plan early

When a consultant loses the job, or accounts agree to stop collecting, an Accounts Manager or Admin can close the plan from the consultant page. The form asks for a reason (Job loss, Settlement/negotiated, Write-off, or Other), notes, and a closure date, and it shows the plan total, the amount already confirmed, and the outstanding balance that will be written off.

The plan status becomes **Closed early**. Instalments that are not fully paid are marked **Waived/Closed**. Those rows leave the missed and overdue report, the monthly quick-update list, and the verification queue. Receipts that were already recorded stay as they are, including their verification state. Reports have a Closed early filter, and each currency has its own written-off total. CSV export and the Google Sheets tabs include the closure status, reason, date, who closed it, and the written-off amount.

An admin can reopen the plan with a reason. That clears the waiver and the instalments go back to paid, partial, pending, or missed from the amounts already received. Staff cannot close a plan, and a manager cannot reopen one. Both actions are checked on the server and written to the audit log.

## Local setup

Requirements: Node.js 22, PostgreSQL 16.

```bash
cp .env.example .env
# create the database, then point DATABASE_URL at it
createdb mig_payments
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev
```

Open [http://127.0.0.1:43123](http://127.0.0.1:43123).

`npm run db:seed` creates the admin from `ADMIN_EMAIL`, `ADMIN_NAME`, and `ADMIN_PASSWORD`, and resets that password each time it runs. It also loads clearly labelled demo people and payment plans.

| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@mig.example | Admin12345! |
| Accounts Manager | manager@mig.example | MigDemo123! |
| Accounts Staff | staff@mig.example | MigDemo123! |
| Viewer | viewer@mig.example | MigDemo123! |

Change these before any shared deployment. Set `SHOW_DEMO_HINTS=false` to hide the demo list on the sign-in page.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server on port 43123 |
| `npm test` | Schedule, missed-payment, and RBAC tests |
| `npm run db:migrate` | Create a new migration while developing |
| `npm run db:deploy` | Apply migrations |
| `npm run db:seed` | Admin user and demo ledger |
| `npm run build` / `npm start` | Production build and server |

Tests use `DATABASE_URL_TEST` (default `postgresql://mig:mig@127.0.0.1:5432/mig_payments_test`). Create that database before `npm test`.

## Environment

See `.env.example` for the full list.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `AUTH_SECRET` | Signs the session cookie. Use at least 16 random characters. |
| `SESSION_HOURS` | Session length. Default 12. |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | Initial admin for the seed |
| `APP_TIMEZONE` | Calendar for “today”, overdue, and the monthly list. Default `America/Toronto`. |
| `SHOW_DEMO_HINTS` | Show seeded passwords on the sign-in page |
| `CRON_SECRET` | Bearer token for the cron routes |
| `SYNC_INTERVAL_HOURS` | How often a long-running server rewrites the spreadsheet. Default 6. |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Service account key (see below) |
| `GOOGLE_SPREADSHEET_ID` | Sheet that receives the mirror |
| `GOOGLE_DRIVE_FOLDER_ID` | Folder that receives daily `.xlsx` backups and the Payment proofs subfolder |
| `PROOF_STORAGE` | `local` disk storage for screenshots |
| `PROOF_STORAGE_DIR` | Override the screenshot directory. Default `data/proofs` |
| `PROOF_MAX_BYTES` | Max size of one screenshot. Default 8 MB |
| `ALLOW_MANAGER_SELF_VERIFICATION` | `true` lets a manager confirm a payment they recorded. Default `false`. Admins can always confirm their own |

Leave the three Google variables empty to run with sync disabled. The rest of the app works, and the Google sync page says Disabled.

## Google Sheets and Drive

The database is the source of truth. Sheets is a mirror so accounts can keep reading the ledger if the app is down. Edits made in the sheet are not copied back.

Tabs written on each sync:

- **Consultants** — name, phone, email, currency, notes
- **Payment Plans** — placement, currency, total, status
- **Instalments** — due date, amounts, and the calculated status
- **Payments** — instalments that have a receipt
- **Notes** — last sync time, and a reminder not to add USD and CAD together

A daily backup is an `.xlsx` workbook (`mig-payments-backup-YYYY-MM-DD.xlsx`) uploaded to the Drive folder.

### Create the service account

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project, for example `MiG Payments`.
2. Enable **Google Sheets API** and **Google Drive API** for that project (APIs & Services → Library).
3. APIs & Services → Credentials → Create credentials → **Service account**. Name it `mig-payments-sync`.
4. Open the service account → Keys → Add key → **JSON**. Download the key file and store it outside the repo. Do not commit it.
5. Copy the service account email (it looks like `mig-payments-sync@your-project.iam.gserviceaccount.com`).

### Share the spreadsheet and folder

1. Create a Google Sheet. The spreadsheet id is the long id in the URL: `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`.
2. Click Share and add the service account email as **Editor**.
3. Create a folder in Google Drive for backups. Open it and copy the folder id from the URL: `https://drive.google.com/drive/folders/<FOLDER_ID>`.
4. Share that folder with the same service account email as **Editor** (or Content manager). The service account cannot see files that are not shared with it, including files in “My Drive”.

### Set the variables

`GOOGLE_SERVICE_ACCOUNT_JSON` accepts any one of these:

- The raw JSON on one line.
- The same JSON encoded as base64 (easier for hosts that mangle quotes).
- An absolute path to the key file on the server.

Then set `GOOGLE_SPREADSHEET_ID` and `GOOGLE_DRIVE_FOLDER_ID`. Restart the app, open **Google sync**, and click **Sync now**. The tabs are created if they are missing.

Example base64:

```bash
base64 -w0 service-account.json
```

### When data is synced

- After every consultant, plan, or payment write, a full resync is queued and attempted immediately.
- If Google returns an error, the job stays pending and is retried with backoff (about 30 seconds, then 2, 10, and 30 minutes) up to 5 attempts. The last error is shown on the Google sync page.
- A long-running `next start` process also rewrites the spreadsheet every `SYNC_INTERVAL_HOURS` and uploads the daily backup if one has not been stored yet today.
- **Sync now** and **Backup to Drive now** run a full pass on demand (Admin and Accounts Manager).

On a host that does not keep a process alive, call the cron routes from an external scheduler. Both require `Authorization: Bearer $CRON_SECRET`.

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/cron/sync
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/cron/backup
```

Suggested schedule: sync hourly, backup once a day. If `CRON_SECRET` is unset, those routes refuse the request.

## Deployment

Run the app as a long-lived Node server in front of Postgres. HTTPS should terminate at your proxy.

```bash
npm ci
npx prisma migrate deploy
npm run db:seed   # first boot only, or whenever you intend to reset the admin password
npm run build
npm start
```

Set a strong `AUTH_SECRET`, a real admin password, `SHOW_DEMO_HINTS=false`, and `CRON_SECRET`. Put Postgres on a private network. The session cookie is `httpOnly`, `SameSite=Lax`, and `Secure` in production.

The in-process scheduler starts when the Node server renders an authenticated page. Serverless platforms that freeze the process should use the cron routes instead.

Dates are calendar dates in `APP_TIMEZONE`, stored as UTC midnight. Money is integer cents.

## Tests

```bash
createdb mig_payments_test
npm test
```

Covered:

- Even schedule generation, remainder on the last instalment, and month-end dates.
- Missed or overdue when a due date is in the past and the amount received is less than the amount due, including partial receipts. Fully paid instalments stay paid. Due today is not overdue.
- Role checks, including the HTTP handlers: staff cannot create consultants or edit plan totals, viewers cannot record payments, managers cannot invite users, and staff can record a payment that is then reported as missed.
- Verification: staff cannot confirm, a manager cannot confirm their own receipt unless `ALLOW_MANAGER_SELF_VERIFICATION` is true, an admin can confirm their own, editing a confirmed payment returns it to pending, and confirmed and unverified amounts are totaled separately.
- Screenshot files: PNG, JPG, WEBP, and PDF signatures are accepted, and other bytes are rejected.
