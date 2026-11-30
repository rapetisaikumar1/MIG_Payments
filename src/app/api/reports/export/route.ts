import { NextResponse } from "next/server";
import { handleError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { filtersFromSearch } from "@/lib/report-filters";
import { reportToCsv, runReport } from "@/lib/queries";

export async function GET(request: Request) {
  try {
    await requirePermission("report:export");
    const url = new URL(request.url);
    const filters = filtersFromSearch(url.searchParams);
    const report = await runReport(filters);
    const csv = reportToCsv(report.rows, report.totals);
    const filename = `mig-payments-${filters.view}-${filters.from || "all"}-to-${filters.to || "all"}.csv`;
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
