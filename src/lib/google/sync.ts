import { Readable } from "node:stream";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatDateOnly, todayISO } from "@/lib/dates";
import { deriveInstalmentStatus } from "@/lib/instalment-status";
import { actualPaymentsText, toActualPaymentView } from "@/lib/serialize";
import { driveConfig, readGoogleConfig, sheetsConfig, type GoogleConfig } from "@/lib/google/config";

const SHEET_TITLES = ["Consultants", "Payment Plans", "Instalments", "Payments", "Notes"] as const;

type SyncResult = {
  status: "disabled" | "invalid" | "ok" | "error";
  message: string;
  sheets?: boolean;
  backup?: boolean;
};

let activeSync: Promise<SyncResult> | null = null;

function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

async function googleAuth(config: GoogleConfig) {
  const { auth } = await import("@googleapis/sheets");
  return new auth.GoogleAuth({
    credentials: config.credentials,
    scopes: [
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/drive",
    ],
  });
}

async function ensureSheets(spreadsheetId: string, auth: Awaited<ReturnType<typeof googleAuth>>) {
  const { sheets: sheetsApi } = await import("@googleapis/sheets");
  const sheets = sheetsApi({ version: "v4", auth });
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const existing = new Set((meta.data.sheets ?? []).map((sheet) => sheet.properties?.title));
  const requests = SHEET_TITLES.filter((title) => !existing.has(title)).map((title) => ({
    addSheet: { properties: { title } },
  }));
  if (requests.length) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests },
    });
  }
  return sheets;
}

async function writeSheet(
  sheets: Awaited<ReturnType<typeof ensureSheets>>,
  spreadsheetId: string,
  title: string,
  values: (string | number)[][],
) {
  await sheets.spreadsheets.values.clear({
    spreadsheetId,
    range: `${title}!A:AZ`,
  });
  if (!values.length) return;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `${title}!A1`,
    valueInputOption: "RAW",
    requestBody: { values },
  });
}

/** The rows written to each mirror sheet (and the backup workbook), header row first. */
export async function loadMirrorRows() {
  const today = todayISO();
  const [consultants, plans] = await Promise.all([
    prisma.consultant.findMany({ orderBy: { name: "asc" } }),
    prisma.paymentPlan.findMany({
      include: {
        consultant: true,
        closedBy: { select: { name: true } },
        instalments: {
          orderBy: { sequence: "asc" },
          include: {
            proofs: { select: { driveUrl: true } },
            recordedBy: { select: { name: true } },
            verifiedBy: { select: { name: true } },
            // Reference-only entries, shown as text in the last column; never totalled.
            actualPayments: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const consultantRows: (string | number)[][] = [
    ["id", "name", "phone", "email", "currency", "notes", "archived", "createdAt", "updatedAt"],
  ];
  for (const consultant of consultants) {
    consultantRows.push([
      consultant.id,
      consultant.name,
      consultant.phone ?? "",
      consultant.email ?? "",
      consultant.currency,
      consultant.notes ?? "",
      consultant.archived ? "yes" : "no",
      consultant.createdAt.toISOString(),
      consultant.updatedAt.toISOString(),
    ]);
  }

  const planRows: (string | number)[][] = [
    [
      "id",
      "consultantId",
      "consultantName",
      "label",
      "currency",
      "totalAmount",
      "totalAmountCents",
      "firstPaymentDate",
      "status",
      "closureReason",
      "closureNotes",
      "closureDate",
      "closedBy",
      "writtenOff",
      "notes",
      "createdAt",
      "updatedAt",
    ],
  ];
  const instalmentRows: (string | number)[][] = [
    [
      "id",
      "planId",
      "consultantId",
      "consultantName",
      "consultantPhone",
      "consultantEmail",
      "sequence",
      "dueDate",
      "currency",
      "amountDue",
      "amountDueCents",
      "amountReceived",
      "amountReceivedCents",
      "dateReceived",
      "account",
      "reference",
      "notes",
      "status",
      "verificationStatus",
      "recordedBy",
      "verifiedBy",
      "verifiedAt",
      "rejectionReason",
      "proofLinks",
      "waived",
      "closureStatus",
      "closureReason",
      "closureDate",
      "closedBy",
      "writtenOff",
      "updatedAt",
      // Appended last so every earlier column keeps its position.
      "actualPayments",
    ],
  ];
  const paymentRows: (string | number)[][] = [
    [
      "instalmentId",
      "consultantName",
      "phone",
      "email",
      "currency",
      "plan",
      "sequence",
      "dueDate",
      "amountDue",
      "amountReceived",
      "dateReceived",
      "account",
      "reference",
      "notes",
      "status",
      "verificationStatus",
      "recordedBy",
      "recordedAt",
      "verifiedBy",
      "verifiedAt",
      "rejectionReason",
      "proofLinks",
      "closureStatus",
      "closureReason",
      "closureDate",
      "closedBy",
      "writtenOff",
      // Appended last so every earlier column keeps its position.
      "actualPayments",
    ],
  ];

  for (const plan of plans) {
    planRows.push([
      plan.id,
      plan.consultantId,
      plan.consultant.name,
      plan.label,
      plan.currency,
      money(plan.totalAmountCents),
      plan.totalAmountCents,
      formatDateOnly(plan.firstPaymentDate),
      plan.status,
      plan.closureReason ?? "",
      plan.closureNotes ?? "",
      plan.closureDate ? formatDateOnly(plan.closureDate) : "",
      plan.closedBy?.name ?? "",
      money(plan.instalments.reduce((sum, row) => sum + (row.waived ? Math.max(0, row.amountDueCents - row.amountReceivedCents) : 0), 0)),
      plan.notes ?? "",
      plan.createdAt.toISOString(),
      plan.updatedAt.toISOString(),
    ]);
    for (const instalment of plan.instalments) {
      const dueDate = formatDateOnly(instalment.dueDate);
      const status = deriveInstalmentStatus({
        dueDate,
        amountDueCents: instalment.amountDueCents,
        amountReceivedCents: instalment.amountReceivedCents,
        today,
        waived: instalment.waived,
      });
      const actualPayments = actualPaymentsText(instalment.actualPayments.map(toActualPaymentView));
      const record = [
        instalment.id,
        plan.id,
        plan.consultantId,
        plan.consultant.name,
        plan.consultant.phone ?? "",
        plan.consultant.email ?? "",
        instalment.sequence,
        dueDate,
        plan.currency,
        money(instalment.amountDueCents),
        instalment.amountDueCents,
        money(instalment.amountReceivedCents),
        instalment.amountReceivedCents,
        instalment.dateReceived ? formatDateOnly(instalment.dateReceived) : "",
        instalment.method ?? "",
        instalment.reference ?? "",
        instalment.notes ?? "",
        status,
        instalment.verificationStatus,
        instalment.recordedBy?.name ?? "",
        instalment.verifiedBy?.name ?? "",
        instalment.verifiedAt ? instalment.verifiedAt.toISOString() : "",
        instalment.rejectionReason ?? "",
        instalment.proofs.map((proof) => proof.driveUrl).filter(Boolean).join(" "),
        instalment.waived ? "yes" : "no",
        plan.status === "CLOSED_EARLY" ? "Closed early" : plan.status,
        plan.closureReason ?? "",
        plan.closureDate ? formatDateOnly(plan.closureDate) : "",
        plan.closedBy?.name ?? "",
        money(instalment.waived ? Math.max(0, instalment.amountDueCents - instalment.amountReceivedCents) : 0),
        instalment.updatedAt.toISOString(),
        actualPayments,
      ];
      instalmentRows.push(record);
      if (instalment.amountReceivedCents > 0 || instalment.dateReceived) {
        paymentRows.push([
          instalment.id,
          plan.consultant.name,
          plan.consultant.phone ?? "",
          plan.consultant.email ?? "",
          plan.currency,
          plan.label,
          instalment.sequence,
          dueDate,
          money(instalment.amountDueCents),
          money(instalment.amountReceivedCents),
          instalment.dateReceived ? formatDateOnly(instalment.dateReceived) : "",
          instalment.method ?? "",
          instalment.reference ?? "",
          instalment.notes ?? "",
          status,
          instalment.verificationStatus,
          instalment.recordedBy?.name ?? "",
          instalment.recordedAt ? instalment.recordedAt.toISOString() : "",
          instalment.verifiedBy?.name ?? "",
          instalment.verifiedAt ? instalment.verifiedAt.toISOString() : "",
          instalment.rejectionReason ?? "",
          instalment.proofs.map((proof) => proof.driveUrl).filter(Boolean).join(" "),
          plan.status === "CLOSED_EARLY" ? "Closed early" : plan.status,
          plan.closureReason ?? "",
          plan.closureDate ? formatDateOnly(plan.closureDate) : "",
          plan.closedBy?.name ?? "",
          money(instalment.waived ? Math.max(0, instalment.amountDueCents - instalment.amountReceivedCents) : 0),
          actualPayments,
        ]);
      }
    }
  }

  return { consultantRows, planRows, instalmentRows, paymentRows, today };
}

export async function runFullSync(): Promise<SyncResult> {
  if (activeSync) return activeSync;
  activeSync = performFullSync().finally(() => {
    activeSync = null;
  });
  return activeSync;
}

async function performFullSync(): Promise<SyncResult> {
  const state = readGoogleConfig();
  if (state.status === "disabled") {
    return { status: "disabled", message: state.reason, sheets: false };
  }
  if (state.status === "invalid") {
    return { status: "invalid", message: state.reason, sheets: false };
  }
  const config = sheetsConfig();
  if (!config?.spreadsheetId) {
    return {
      status: "invalid",
      message: "Set GOOGLE_SPREADSHEET_ID to mirror data into Google Sheets.",
      sheets: false,
    };
  }

  await touchState({ lastAttemptAt: new Date(), lastError: null });
  try {
    const auth = await googleAuth(config);
    const sheets = await ensureSheets(config.spreadsheetId, auth);
    const data = await loadMirrorRows();
    await writeSheet(sheets, config.spreadsheetId, "Consultants", data.consultantRows);
    await writeSheet(sheets, config.spreadsheetId, "Payment Plans", data.planRows);
    await writeSheet(sheets, config.spreadsheetId, "Instalments", data.instalmentRows);
    await writeSheet(sheets, config.spreadsheetId, "Payments", data.paymentRows);
    await writeSheet(sheets, config.spreadsheetId, "Notes", [
      ["MiG Payments mirror"],
      ["This spreadsheet is written by the app. Edits here are not copied back."],
      ["Different currencies are never added together. Totals must stay per currency."],
      ["Last full sync", new Date().toISOString()],
      ["Business date", data.today],
      ["Service account", config.credentials.client_email],
    ]);
    await prisma.syncJob.updateMany({
      where: { status: "pending", kind: "full" },
      data: { status: "done", lastError: null },
    });
    await touchState({ lastSuccessAt: new Date(), lastError: null });
    return { status: "ok", message: "Spreadsheet updated.", sheets: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google Sheets sync failed";
    await touchState({ lastError: message });
    await prisma.syncJob.updateMany({
      where: { status: "pending", kind: "full" },
      data: { lastError: message },
    });
    return { status: "error", message, sheets: false };
  }
}

export async function runBackup(): Promise<SyncResult> {
  const config = driveConfig();
  if (!config?.folderId) {
    const state = readGoogleConfig();
    if (state.status === "disabled") return { status: "disabled", message: state.reason, backup: false };
    if (state.status === "invalid") return { status: "invalid", message: state.reason, backup: false };
    return {
      status: "invalid",
      message: "Set GOOGLE_DRIVE_FOLDER_ID to store daily backups.",
      backup: false,
    };
  }
  try {
    const ExcelJS = (await import("exceljs")).default;
    const data = await loadMirrorRows();
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "MiG Payments";
    addSheet(workbook, "Consultants", data.consultantRows);
    addSheet(workbook, "Payment Plans", data.planRows);
    addSheet(workbook, "Instalments", data.instalmentRows);
    addSheet(workbook, "Payments", data.paymentRows);
    const raw = await workbook.xlsx.writeBuffer();
    const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    const { drive: driveApi } = await import("@googleapis/drive");
    const auth = await googleAuth(config);
    const drive = driveApi({ version: "v3", auth });
    const stamp = todayISO();
    await drive.files.create({
      requestBody: {
        name: `mig-payments-backup-${stamp}.xlsx`,
        parents: [config.folderId],
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
      media: {
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        body: Readable.from(buffer),
      },
      fields: "id, name",
      supportsAllDrives: true,
    });
    await touchState({ lastBackupAt: new Date(), lastBackupError: null });
    return { status: "ok", message: `Backup mig-payments-backup-${stamp}.xlsx uploaded.`, backup: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google Drive backup failed";
    await touchState({ lastBackupError: message });
    return { status: "error", message, backup: false };
  }
}

function addSheet(workbook: { addWorksheet: (name: string) => { addRow: (row: unknown[]) => void; getRow: (n: number) => { font: object } } }, name: string, rows: (string | number)[][]) {
  const sheet = workbook.addWorksheet(name);
  for (const row of rows) sheet.addRow(row);
  sheet.getRow(1).font = { bold: true };
}

async function touchState(data: {
  lastAttemptAt?: Date;
  lastSuccessAt?: Date;
  lastBackupAt?: Date;
  lastError?: string | null;
  lastBackupError?: string | null;
}) {
  await prisma.syncState.upsert({
    where: { id: 1 },
    create: { id: 1, ...data },
    update: data,
  });
}

export async function enqueueFullSync() {
  if (!sheetsConfig()) return;
  await prisma.syncJob.create({ data: { kind: "full", status: "pending" } });
  const drain = () =>
    processQueue().catch((error) => {
      console.error("Google sync queue failed", error);
    });
  try {
    // Inside a request, after() keeps the serverless function alive until the sync finishes.
    after(drain);
  } catch {
    // Outside a request scope (scripts, tests) after() throws; run it in the background.
    void drain();
  }
}

export async function afterWrite() {
  try {
    await enqueueFullSync();
  } catch (error) {
    console.error("Could not queue Google sync", error);
  }
}

const BACKOFF_MS = [0, 30_000, 120_000, 600_000, 1_800_000];
const DONE_JOB_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export async function processQueue() {
  if (!sheetsConfig()) return { status: "disabled" as const };
  const jobs = await prisma.syncJob.findMany({
    where: { status: "pending", kind: "full" },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  if (!jobs.length) return { status: "idle" as const };
  const oldest = jobs[0];
  const wait = BACKOFF_MS[Math.min(oldest.attempts, BACKOFF_MS.length - 1)] ?? 0;
  if (oldest.attempts > 0 && Date.now() - oldest.updatedAt.getTime() < wait) {
    return { status: "waiting" as const };
  }
  const result = await runFullSync();
  if (result.status !== "ok") {
    for (const job of jobs) {
      const attempts = job.attempts + 1;
      await prisma.syncJob.update({
        where: { id: job.id },
        data: {
          attempts,
          lastError: result.message,
          status: attempts >= 5 ? "failed" : "pending",
        },
      });
    }
  }
  // Finished jobs are never shown, so keep the table from growing forever.
  await prisma.syncJob
    .deleteMany({ where: { status: "done", createdAt: { lt: new Date(Date.now() - DONE_JOB_RETENTION_MS) } } })
    .catch((error) => console.error("Could not prune finished sync jobs", error));
  return result;
}

export async function maybeDailyBackup() {
  if (!driveConfig()) return;
  const state = await prisma.syncState.findUnique({ where: { id: 1 } });
  if (state?.lastBackupAt && todayISO(undefined, state.lastBackupAt) === todayISO()) return;
  await runBackup();
}

export async function getSyncStatus() {
  const config = readGoogleConfig();
  const [state, pending, failed] = await Promise.all([
    prisma.syncState.findUnique({ where: { id: 1 } }),
    prisma.syncJob.count({ where: { status: "pending" } }),
    prisma.syncJob.count({ where: { status: "failed" } }),
  ]);
  return {
    configured: config.status === "ready",
    status: config.status,
    reason: config.status === "ready" ? null : config.reason,
    email: config.status === "ready" ? config.email : null,
    sheets: config.status === "ready" ? config.sheets : false,
    drive: config.status === "ready" ? config.drive : false,
    lastAttemptAt: state?.lastAttemptAt?.toISOString() ?? null,
    lastSuccessAt: state?.lastSuccessAt?.toISOString() ?? null,
    lastBackupAt: state?.lastBackupAt?.toISOString() ?? null,
    lastError: state?.lastError ?? null,
    lastBackupError: state?.lastBackupError ?? null,
    pendingJobs: pending,
    failedJobs: failed,
  };
}

const PROOF_FOLDER_NAME = "Payment proofs";

export async function uploadProofToDrive(file: {
  name: string;
  bytes: Buffer;
  contentType: string;
}): Promise<{ fileId: string; url: string } | null> {
  const config = driveConfig();
  if (!config?.folderId) return null;
  const { drive: driveApi } = await import("@googleapis/drive");
  const auth = await googleAuth(config);
  const drive = driveApi({ version: "v3", auth });
  const parentQuery = [
    `name = '${PROOF_FOLDER_NAME.replace(/'/g, "\\'")}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    `'${config.folderId}' in parents`,
    "trashed = false",
  ].join(" and ");
  const existing = await drive.files.list({
    q: parentQuery,
    fields: "files(id, name)",
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
    pageSize: 1,
  });
  let folderId = existing.data.files?.[0]?.id;
  if (!folderId) {
    const created = await drive.files.create({
      requestBody: {
        name: PROOF_FOLDER_NAME,
        mimeType: "application/vnd.google-apps.folder",
        parents: [config.folderId],
      },
      fields: "id",
      supportsAllDrives: true,
    });
    folderId = created.data.id ?? undefined;
  }
  if (!folderId) return null;
  const uploaded = await drive.files.create({
    requestBody: {
      name: file.name,
      parents: [folderId],
    },
    media: {
      mimeType: file.contentType,
      body: Readable.from(file.bytes),
    },
    fields: "id, webViewLink",
    supportsAllDrives: true,
  });
  const fileId = uploaded.data.id;
  if (!fileId) return null;
  return {
    fileId,
    url: uploaded.data.webViewLink || `https://drive.google.com/file/d/${fileId}/view`,
  };
}
