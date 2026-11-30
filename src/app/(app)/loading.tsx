import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      {/* Page header: title + actions */}
      <div className="mb-5 flex items-start justify-between gap-6">
        <div className="space-y-2 pt-1.5">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3.5 w-72 max-w-full" />
        </div>
        <Skeleton className="h-8 w-28 rounded-md" />
      </div>
      {/* Summary strip */}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="-mt-px -ml-px grid grid-cols-2 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="border-t border-l border-border px-4 py-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-2.5 h-5 w-28" />
            </div>
          ))}
        </div>
      </div>
      {/* Toolbar + table */}
      <div className="mt-8 mb-3 flex items-center gap-2">
        <Skeleton className="h-8 w-64 max-w-full rounded-md" />
        <Skeleton className="hidden h-8 w-32 rounded-md sm:block" />
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex h-8 items-center border-b border-border bg-muted px-4">
          <Skeleton className="h-2.5 w-full max-w-md" />
        </div>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex h-10 items-center gap-4 border-b border-border px-4 last:border-0">
            <Skeleton className="h-3 w-40 max-w-full" />
            <div className="flex-1" />
            <Skeleton className="hidden h-3 w-20 sm:block" />
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-4 w-14" />
          </div>
        ))}
      </div>
    </div>
  );
}
