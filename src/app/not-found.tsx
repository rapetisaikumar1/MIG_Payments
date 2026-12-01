import Image from "next/image";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import migMark from "@/assets/mig-mark.png";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Image src={migMark} alt="" aria-hidden className="h-4 w-auto shrink-0" />
          <span className="tabular">404</span>
        </p>
        <h1 className="mt-3 text-xl leading-7 font-semibold tracking-[-0.012em] text-foreground">That page is not in the ledger</h1>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
          The consultant or plan may have been archived, or the link is out of date.
        </p>
        <Link href="/" className={buttonVariants({ className: "mt-4" })}>
          Back to the overview
        </Link>
      </div>
    </div>
  );
}
