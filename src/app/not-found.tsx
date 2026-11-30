import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md text-center">
        <span
          aria-hidden
          className="mx-auto flex size-10 items-center justify-center rounded-lg bg-primary text-base font-bold text-primary-foreground shadow-sm"
        >
          M
        </span>
        <p className="mt-6 text-sm font-semibold text-primary tabular">404</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-foreground">That page is not in the ledger</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          The consultant or plan may have been archived, or the link is out of date.
        </p>
        <Link href="/" className={buttonVariants({ className: "mt-6" })}>
          Back to the overview
        </Link>
      </div>
    </div>
  );
}
