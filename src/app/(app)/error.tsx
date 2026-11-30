"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";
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
    <div className="flex min-h-[60vh] items-center justify-center py-10">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-6 text-center shadow-xs sm:p-8">
        <div className="mx-auto mb-4 flex size-10 items-center justify-center rounded-lg bg-danger-soft text-danger">
          <TriangleAlert className="size-5" />
        </div>
        <h1 className="text-lg font-semibold tracking-[-0.01em] text-foreground">Something went wrong</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          This page could not be loaded. Your data is safe — try again, and if it keeps happening let an admin know.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-xs text-subtle-foreground">Reference: {error.digest}</p>
        ) : null}
        <div className="mt-6 flex flex-col-reverse justify-center gap-2 sm:flex-row">
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            Back to overview
          </Link>
          <Button onClick={() => reset()}>
            <RotateCw />
            Try again
          </Button>
        </div>
      </div>
    </div>
  );
}
