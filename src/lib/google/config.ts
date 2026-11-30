import fs from "node:fs";

export type ServiceAccount = {
  client_email: string;
  private_key: string;
  project_id?: string;
};

export type GoogleConfig = {
  credentials: ServiceAccount;
  spreadsheetId: string | null;
  folderId: string | null;
};

export type GoogleConfigState =
  | { status: "disabled"; reason: string }
  | { status: "invalid"; reason: string }
  | { status: "ready"; config: GoogleConfig; email: string; sheets: boolean; drive: boolean };

function decodeJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  if (trimmed.startsWith("/") || trimmed.startsWith(".")) {
    if (!fs.existsSync(trimmed)) {
      throw new Error(`Service account file not found at ${trimmed}`);
    }
    return JSON.parse(fs.readFileSync(trimmed, "utf8"));
  }
  const decoded = Buffer.from(trimmed, "base64").toString("utf8");
  if (decoded.trim().startsWith("{")) return JSON.parse(decoded);
  throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON must be JSON, base64 JSON, or a file path");
}

export function readGoogleConfig(): GoogleConfigState {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim() ?? "";
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID?.trim() || null;
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() || null;
  if (!raw && !spreadsheetId && !folderId) {
    return {
      status: "disabled",
      reason: "Google credentials are not configured. The app keeps working; sync stays off.",
    };
  }
  if (!raw) {
    return {
      status: "invalid",
      reason: "Set GOOGLE_SERVICE_ACCOUNT_JSON to the service account key.",
    };
  }
  try {
    const parsed = decodeJson(raw) as Partial<ServiceAccount> | null;
    if (!parsed || typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") {
      return {
        status: "invalid",
        reason: "The service account JSON needs client_email and private_key.",
      };
    }
    const credentials: ServiceAccount = {
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, "\n"),
      project_id: typeof parsed.project_id === "string" ? parsed.project_id : undefined,
    };
    return {
      status: "ready",
      email: credentials.client_email,
      sheets: Boolean(spreadsheetId),
      drive: Boolean(folderId),
      config: { credentials, spreadsheetId, folderId },
    };
  } catch (error) {
    // JSON.parse messages can quote part of the key, and this reason is shown on /sync
    // and stored in the DB, so never pass parse error text through.
    return {
      status: "invalid",
      reason:
        error instanceof Error && !(error instanceof SyntaxError)
          ? error.message
          : "Could not read the service account JSON",
    };
  }
}

export function sheetsConfig(): GoogleConfig | null {
  const state = readGoogleConfig();
  if (state.status !== "ready" || !state.config.spreadsheetId) return null;
  return state.config;
}

export function driveConfig(): GoogleConfig | null {
  const state = readGoogleConfig();
  if (state.status !== "ready" || !state.config.folderId) return null;
  return state.config;
}
