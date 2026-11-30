import { formatTimestamp } from "@/lib/dates";

/** "Mar 4, 2026, 3:15 PM" in the app time zone. Server-side only (reads the configured zone). */
export function formatDateTime(iso: string | Date): string {
  return formatTimestamp(typeof iso === "string" ? new Date(iso) : iso);
}

/** "just now", "5 min ago", "3 hours ago", "yesterday", "4 days ago", then the date. */
export function formatRelative(iso: string | Date, now = new Date()): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000);
  if (seconds < 0) return formatDateTime(date);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return formatDateTime(date).replace(/,\s[^,]*$/, "");
}

/** Date only: "Mar 4, 2026". */
export function formatDate(iso: string | Date): string {
  return formatDateTime(iso).replace(/,\s[^,]*$/, "");
}

/** Server-safe twin of `initialsOf` (ui/avatar is a client module): "Ada Lovelace" -> "AL". */
export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}
