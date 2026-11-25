import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
      <p className="font-display text-4xl text-primary">MiG</p>
      <h1 className="mt-4 font-display text-3xl">That page is not in the ledger</h1>
      <p className="mt-2 text-sm text-muted-foreground">The consultant or plan may have been archived, or the link is out of date.</p>
      <Link href="/" className="mt-6 text-sm text-primary hover:underline">
        Back to the overview
      </Link>
    </div>
  );
}
