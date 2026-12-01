# MiG Payments

Accounts workspace for MiG, a staffing and consulting firm. When a consultant lands a full-time job, the accounts team builds a repayment plan, records each instalment, and follows up on anything overdue. Amounts in USD and CAD are stored and totaled separately.

## Run locally in VS Code

Works on Windows and Mac. This project was built with Node.js 22 LTS.

1. Install [Node.js 22 LTS](https://nodejs.org/) (the `node` and `npm` commands must be on your PATH).
2. Install Docker (Docker Desktop, or Colima on Mac) and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started), then start the local Supabase stack from this folder. It runs Postgres 17 and Storage with the private `payment-proofs` bucket, on ports 56320–56329 so it does not clash with other projects:
   ```bash
   supabase start
   supabase status   # prints the local URL and keys
   psql "postgresql://postgres:postgres@127.0.0.1:56322/postgres" -c "CREATE DATABASE mig_payments_test;"
   ```
3. Open the folder in VS Code. Accept the prompt to install the recommended Prisma, ESLint, and Prettier extensions.
4. Copy the env file and set the values you will actually use. The copied example matches the local Supabase stack; paste `SERVICE_ROLE_KEY` from `supabase status` into `SUPABASE_SERVICE_ROLE_KEY`. Change `AUTH_SECRET`, `CRON_SECRET`, and `ADMIN_PASSWORD` before anyone else can reach the app. Leave the three `GOOGLE_*` values empty to run with Sheets sync disabled.

```bash
cp .env.example .env
```

On Windows PowerShell: `Copy-Item .env.example .env`

| Variable | What to set |
| --- | --- |
| `DATABASE_URL`, `DIRECT_URL` | `postgresql://postgres:postgres@127.0.0.1:56322/postgres` |
| `DATABASE_URL_TEST` | `postgresql://postgres:postgres@127.0.0.1:56322/mig_payments_test` (only needed for `npm test`) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | `http://127.0.0.1:56321` and the key from `supabase status` |
| `AUTH_SECRET` | A random string of at least 16 characters |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | The first admin created by the seed |
| `CRON_SECRET` | Any long random string if you will call the cron routes |
| `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SPREADSHEET_ID`, `GOOGLE_DRIVE_FOLDER_ID` | Leave blank unless you are wiring Google |

5. Install, migrate, seed, and start:

```bash
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev
```

6. Open [http://127.0.0.1:43123](http://127.0.0.1:43123). After seeding, sign in as `admin@mig.example` / `Admin12345!` unless you changed `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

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

Sign-up is closed. A user with **Manage users** creates each account directly and sets a temporary password; the person must choose their own password at first sign-in.

## Users, roles and permissions

Access is role-based and enforced on the server (every API route and page), not only in the interface. Roles live in the database and are managed under **Administration → Roles**; people are managed under **Administration → Users** (create, edit, assign a role, activate/deactivate, reset password, see last sign-in and activity).

Permissions by module: Dashboard (view); Consultants (view, create, edit, delete/archive); Payment plans (create, edit, delete, close early, reopen); Payments (manage payments, verify payments, confirm own payments); Reports (view, export); Audit log (view); Users (view, manage); Roles (view, manage); Google Sync (manage).

Default roles (starting points; all except Super Admin can be edited, and custom roles can be added):

| | Super Admin | Admin | Accounts Staff | Viewer |
| --- | --- | --- | --- | --- |
| Manage users and roles | Yes | | | |
| Create, edit, archive consultants | Yes | Yes | | |
| Create, edit, delete, cancel plans | Yes | Yes | | |
| Record payments, attach screenshots, monthly quick update | Yes | Yes | Yes | |
| Confirm or reject a payment | Yes, including their own | Yes, except a payment they recorded | | |
| Close a plan early and write off the balance | Yes | Yes | | |
| Reopen a plan closed early | Yes | | | |
| View dashboard, consultants, plans and reports; export CSV | Yes | Yes | Yes | Yes |
| Read the audit log | Yes | Yes | | |
| Run Google sync or a Drive backup | Yes | Yes | | |

Safeguards: Super Admin always has every permission and cannot be edited or deleted. Only a Super Admin can assign the Super Admin role or manage a Super Admin. Anyone else can only grant permissions they hold themselves, cannot edit their own role, and can only manage users whose role is within their own permissions. Nobody can change their own role or deactivate themselves. The database refuses to remove or deactivate the last active Super Admin and to delete a system role or a role that still has users. Password resets, deactivation, role changes and sign-out end the person's existing sessions.

The audit log records who changed a profile, plan, payment, user, role, or permission, with the values before and after. Account activation, deactivation, password resets and password changes are logged too (never the passwords). Confirmations, rejections, and screenshot uploads are logged too.

## Screenshots and verification

When someone records a payment, on the consultant page or the monthly list, they can attach one or more transaction screenshots. The form accepts a file picker, a drag-and-drop, and a paste from the clipboard (Ctrl+V or Cmd+V). PNG, JPG, WEBP, and PDF files are accepted, up to 8 MB each and 8 files per payment. Thumbnails open a larger preview.

Files are stored outside the public web root (`PROOF_STORAGE=local`, directory `PROOF_STORAGE_DIR` or `data/proofs`). They are served only from `/api/proofs/[id]` after a signed-in user with view access is checked. The storage helper is a small interface (`ProofStorage`) so another backend can replace the local disk.

If Google Drive is configured, each proof is also uploaded into a **Payment proofs** folder inside the backup folder. The Drive link is written on the Payments sheet tab, along with verification status, who recorded it, who verified it, and when.

Every receipt with an amount starts as **Awaiting verification**. Someone with **Verify payments** (by default Admin or Super Admin) reviews it, including the screenshot, and either confirms it or rejects it with a reason. Accounts Staff cannot confirm. Nobody can confirm a payment they recorded themselves unless their role has **Confirm own payments** (Super Admin by default). Set `ALLOW_MANAGER_SELF_VERIFICATION=true` only if everyone who can verify should be allowed to confirm their own receipts. Editing a confirmed or rejected payment, or changing its screenshots, sends it back to pending verification.

The Verify page lists the queue, with counts and filters. Reports, CSV export, and the spreadsheet show the verification status, the verifier, and the time. Received totals are split into confirmed and unverified for each currency. Unverified means pending or rejected. USD and CAD stay separate.

## Closing a plan early

When a consultant loses the job, or accounts agree to stop collecting, someone with **Close early** (by default Admin or Super Admin) can close the plan from the consultant page. The form asks for a reason (Job loss, Settlement/negotiated, Write-off, or Other), notes, and a closure date, and it shows the plan total, the amount already confirmed, and the outstanding balance that will be written off.

The plan status becomes **Closed early**. Instalments that are not fully paid are marked **Waived/Closed**. Those rows leave the missed and overdue report, the monthly quick-update list, and the verification queue. Receipts that were already recorded stay as they are, including their verification state. Reports have a Closed early filter, and each currency has its own written-off total. CSV export and the Google Sheets tabs include the closure status, reason, date, who closed it, and the written-off amount.

A Super Admin (or a role with **Reopen**) can reopen the plan with a reason. That clears the waiver and the instalments go back to paid, partially paid, pending, or overdue from the amounts already received. With the default roles, staff cannot close a plan and an Admin cannot reopen one. Both actions are checked on the server and written to the audit log.

## Local setup

Requirements: Node.js 22, Docker, and the Supabase CLI.

```bash
supabase start
cp .env.example .env   # then set SUPABASE_SERVICE_ROLE_KEY from `supabase status`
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
| Admin | manager@mig.example | MigDemo123! |
| Accounts Staff | staff@mig.example | MigDemo123! |
| Viewer | viewer@mig.example | MigDemo123! |

Change these before any shared deployment. Set `SHOW_DEMO_HINTS=false` to hide the demo list on the sign-in page. The seed refuses to run against a database that is not on this machine unless `SEED_ALLOW_REMOTE=true` is set, so it cannot reset passwords or demo data in production by accident.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server on port 43123 |
| `npm test` | Schedule, missed-payment, and RBAC tests |
| `npm run db:migrate` | Create a new migration while developing |
| `npm run db:deploy` | Apply migrations |
| `npm run db:seed` | Admin user and demo ledger |
| `npm run build` / `npm start` | Production build and server |

Tests use `DATABASE_URL_TEST` (default `postgresql://postgres:postgres@127.0.0.1:56322/mig_payments_test`). Create that database before `npm test`. Tests empty every table, so never point it at real data.

## Environment

See `.env.example` for the full list.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string the app uses. On Supabase: the transaction pooler (port 6543) with `?pgbouncer=true&connection_limit=1` |
| `DIRECT_URL` | Connection used only by `prisma migrate`. On Supabase: the session pooler or direct connection (port 5432) |
| `AUTH_SECRET` | Signs the session cookie. Use 32 or more random characters (the app refuses anything shorter than 16). |
| `SESSION_HOURS` | Session length. Default 12. |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | Initial admin for the seed |
| `APP_TIMEZONE` | Calendar for “today”, overdue, and the monthly list. Default `America/Toronto`. |
| `SHOW_DEMO_HINTS` | Show seeded passwords on the sign-in page |
| `CRON_SECRET` | Bearer token for the cron routes |
| `SYNC_INTERVAL_HOURS` | How often a long-running server rewrites the spreadsheet. Default 6. |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Service account key (see below) |
| `GOOGLE_SPREADSHEET_ID` | Sheet that receives the mirror |
| `GOOGLE_DRIVE_FOLDER_ID` | Folder that receives daily `.xlsx` backups and the Payment proofs subfolder |
| `PROOF_STORAGE` | `supabase` (private Storage bucket; required on Vercel) or `local` (disk, for a self-hosted server). Default `local` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase project URL and service-role key. Server-side only. `SUPABASE_URL` must also be present at build time |
| `SUPABASE_PROOF_BUCKET` | Storage bucket for screenshots. Default `payment-proofs` |
| `PROOF_STORAGE_DIR` | Override the screenshot directory for `local`. Default `data/proofs` |
| `PROOF_MAX_BYTES` | Max size of one screenshot. Default 8 MB |
| `ALLOW_MANAGER_SELF_VERIFICATION` | `true` lets anyone who can verify confirm a payment they recorded. Default `false`. Roles with *Confirm own payments* (Super Admin) always can |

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
3. Create the backup folder inside a **Shared drive** (Google Workspace), not in “My Drive”. Service accounts have no storage quota of their own, so uploads into a folder in someone’s My Drive fail with “Service Accounts do not have storage quota”, and no backup or screenshot copy is stored. Open the folder and copy the folder id from the URL: `https://drive.google.com/drive/folders/<FOLDER_ID>`.
4. Add the service account email as a member of that Shared drive (or of the folder) with **Content manager** access. The service account cannot see files that are not shared with it.
5. After the first backup, open **Google sync** and check that the last backup time is set and no backup error is shown.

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
- **Sync now** and **Backup to Drive now** run a full pass on demand (roles with *Manage Google Sync*; by default Super Admin and Admin).

On a host that does not keep a process alive, call the cron routes from an external scheduler. Both require `Authorization: Bearer $CRON_SECRET`.

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/cron/sync
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/cron/backup
```

Suggested schedule: sync hourly, backup once a day. If `CRON_SECRET` is unset, those routes refuse the request.

## Deployment (Vercel + Supabase)

The app runs on Vercel. Postgres and screenshot files live in Supabase.

**Supabase project**

1. Create a project in the region closest to your Vercel functions, and set the Vercel project's function region to match.
2. Project Settings → API (Data API): turn the Data API off, or remove `public` from the exposed schemas. The app talks to Postgres through Prisma only. Row level security is also enabled on every table by the migrations, so the public API key cannot read them either way.
3. Storage: the bucket `payment-proofs` must exist and be **private**. `scripts/upload-proofs-to-supabase.mjs` creates it if it is missing.
4. Connection strings (Connect button): `DATABASE_URL` = transaction pooler, port 6543, plus `?pgbouncer=true&connection_limit=1`; `DIRECT_URL` = session pooler, port 5432.

**Vercel environment variables**: `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `CRON_SECRET`, `APP_TIMEZONE`, `SHOW_DEMO_HINTS=false`, `PROOF_STORAGE=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, plus the Google variables if you use sync. Use the raw or base64 service-account JSON, not a file path.

**Schema changes** are applied from your machine or CI, not during the Vercel build (preview deployments would otherwise migrate production):

```bash
DATABASE_URL="$DIRECT_URL" npx prisma migrate deploy
```

Use only `migrate deploy` against production, never `npm run db:migrate` (`prisma migrate dev`), which can offer to reset the database. Keep the project `.env` pointed at the local stack. If you need production values on your machine, pass them for a single command as above instead of saving them in `.env`, because `npm run dev`, `npm run db:migrate`, and `npx prisma studio` all read `.env`.

**Background work**: `vercel.json` schedules `/api/cron/sync` and `/api/cron/backup` once a day (the most the Hobby plan allows; change the schedules on Pro). Vercel sends `Authorization: Bearer $CRON_SECRET`. Sync after each change runs after the response is sent, using Next.js `after()`.

**Large screenshots**: Vercel limits request and response bodies to 4.5 MB, so the browser uploads screenshots straight to Storage with a one-time signed URL, and the server then checks the file before saving it. Screenshots over 4 MB are viewed through a 60-second signed link after the usual permission check.

Do not run `npm run db:seed` against production: it resets the admin password and re-creates the demo accounts and demo ledger. Users move across with the data (below). If that data came from the seed, sign in as admin straight after the move, change the admin password, and deactivate the demo manager, staff and viewer accounts, because their passwords are published in this README.

### Moving existing data into Supabase

Run these from your machine. The source database is only read. Both steps refuse to overwrite existing data and can be re-run safely.

```bash
brew install libpq && export PATH="/opt/homebrew/opt/libpq/bin:$PATH"   # pg_dump/psql 17+

# 1. Create the schema on Supabase, copy every row, and verify row counts + checksums per table
SOURCE_DATABASE_URL="postgresql://mig:mig@127.0.0.1:5432/mig_payments" \
TARGET_DATABASE_URL="<Supabase DIRECT_URL>" \
./scripts/migrate-to-supabase.sh

# 2. Copy screenshot files from data/proofs into the private bucket and verify each one
DATABASE_URL="<Supabase DIRECT_URL>" SUPABASE_URL="https://<ref>.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="<service-role key>" node scripts/upload-proofs-to-supabase.mjs
```

Take a `pg_dump` backup of the source first. After both steps pass, point the Vercel variables at Supabase and redeploy. User ids are unchanged, so existing sessions keep working if `AUTH_SECRET` stays the same; rotate it to sign everyone out.

### Self-hosting instead

A long-running Node server also works (`npm run build && npm start`) with `PROOF_STORAGE=local` or `supabase`. There the in-process scheduler runs sync every `SYNC_INTERVAL_HOURS`. Behind a reverse proxy, forward the original host (`proxy_set_header Host $host;` or `X-Forwarded-Host`): API writes whose `Origin` does not match the host are refused as cross-site requests.

Dates are calendar dates in `APP_TIMEZONE`, stored as UTC midnight. Money is integer cents.

## Tests

```bash
psql "postgresql://postgres:postgres@127.0.0.1:56322/postgres" -c "CREATE DATABASE mig_payments_test;"
npm test
```

Covered:

- Even schedule generation, remainder on the last instalment, and month-end dates.
- Missed or overdue when a due date is in the past and the amount received is less than the amount due, including partial receipts. Fully paid instalments stay paid. Due today is not overdue.
- Role checks, including the HTTP handlers: staff cannot create consultants or edit plan totals, viewers cannot record payments, Admins cannot manage users, and staff can record a payment that is then reported as missed.
- Verification: staff cannot confirm, an Admin cannot confirm their own receipt unless `ALLOW_MANAGER_SELF_VERIFICATION` is true, a Super Admin can confirm their own, editing a confirmed payment returns it to pending, and confirmed and unverified amounts are totaled separately.
- Screenshot files: PNG, JPG, WEBP, and PDF signatures are accepted, and other bytes are rejected.
