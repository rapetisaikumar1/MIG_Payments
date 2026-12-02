import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/**
 * notFound() from a signed-in page (e.g. an archived consultant or a deleted plan):
 * rendered inside the app shell so the sidebar stays. Unknown URLs still use src/app/not-found.tsx.
 */
export default function AppNotFound() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center py-10">
      <div className="w-full max-w-md">
        <p className="text-[13px] text-muted-foreground tabular">404</p>
        <h1 className="mt-1 text-[15px] leading-6 font-semibold text-foreground">That page is not in the ledger</h1>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
          The consultant or plan may have been archived, or the link is out of date.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/" className={buttonVariants()}>
            Back to overview
          </Link>
        </div>
      </div>
    </div>
  );
}
