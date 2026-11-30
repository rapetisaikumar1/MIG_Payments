"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] items-center justify-center py-10">
      <div className="w-full max-w-md">
        <h1 className="text-[15px] leading-6 font-semibold text-foreground">Something went wrong</h1>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
          This page could not be loaded. Your data is safe — try again, and if it keeps happening let an admin know.
        </p>
        {error.digest ? (
          <p className="mt-2 font-mono text-xs text-muted-foreground">Reference: {error.digest}</p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => reset()}>
            <RotateCw />
            Try again
          </Button>
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            Back to overview
          </Link>
        </div>
      </div>
    </div>
  );
}
