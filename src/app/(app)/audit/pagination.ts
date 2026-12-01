export const AUDIT_PAGE_SIZE = 50;

/** The ?page= value as a page number: anything missing, invalid or below 1 is page 1. */
export function parseAuditPage(value: string | undefined): number {
  const requested = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(requested) && requested > 1 ? requested : 1;
}

export function auditPageCount(total: number): number {
  return Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
}

/**
 * Where to send a request for a page past the end (stale link, hand-edited URL, or the
 * filters now match fewer entries): the last page. Null when `page` exists.
 */
export function auditPageRedirect(page: number, total: number): number | null {
  const pageCount = auditPageCount(total);
  return page > pageCount ? pageCount : null;
}
