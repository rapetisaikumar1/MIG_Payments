import { LoginForm } from "@/components/login-form";

export const metadata = { title: "Sign in" };

function safeNext(value: string | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const flag = process.env.SHOW_DEMO_HINTS;
  const showDemo = flag === "true" || (flag !== "false" && process.env.NODE_ENV !== "production");

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_0.9fr]">
      <section className="relative hidden overflow-hidden bg-sidebar text-sidebar-foreground lg:flex lg:flex-col lg:justify-between lg:px-14 lg:py-12">
        <div>
          <p className="font-display text-5xl text-sidebar-primary">MiG</p>
          <p className="mt-2 text-xs tracking-[0.22em] uppercase text-sidebar-foreground/70">Payments</p>
        </div>
        <div className="max-w-md">
          <h1 className="font-display text-4xl leading-tight">
            Consultant repayment plans, kept in one ledger.
          </h1>
          <p className="mt-4 text-base text-sidebar-foreground/75">
            When a placement becomes a full-time job, accounts builds the instalment schedule, records what arrives, and sees what is overdue — in USD and CAD, never mixed.
          </p>
        </div>
        <p className="text-sm text-sidebar-foreground/55">Staffing and consulting · accounts workspace</p>
      </section>
      <section className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <p className="font-display text-4xl text-primary">MiG</p>
            <p className="text-xs tracking-[0.18em] text-muted-foreground uppercase">Payments</p>
          </div>
          <h2 className="font-display text-3xl">Sign in</h2>
          <p className="mt-2 mb-6 text-sm text-muted-foreground">
            Accounts staff only. Ask an admin if you need an account — there is no public sign-up.
          </p>
          <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
            <LoginForm nextPath={safeNext(params.next)} />
          </div>
          {showDemo ? (
            <div className="mt-5 rounded-2xl border border-dashed border-border bg-card/60 p-4 text-sm">
              <p className="font-medium">Seeded demo sign-in</p>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                <li>Admin · admin@mig.example · Admin12345!</li>
                <li>Accounts Manager · manager@mig.example · MigDemo123!</li>
                <li>Accounts Staff · staff@mig.example · MigDemo123!</li>
                <li>Viewer · viewer@mig.example · MigDemo123!</li>
              </ul>
              <p className="mt-2 text-xs">These accounts exist after `npm run db:seed`. Hide this panel with SHOW_DEMO_HINTS=false.</p>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
