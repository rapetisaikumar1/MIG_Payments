import { Clock } from "lucide-react";
import { LoginForm } from "@/components/login-form";
import { safeNextPath as safeNext } from "@/lib/safe-redirect";
import { Alert, AlertDescription } from "@/components/ui/alert";

export const metadata = { title: "Sign in" };


export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; expired?: string }>;
}) {
  const params = await searchParams;
  const flag = process.env.SHOW_DEMO_HINTS;
  const showDemo = flag === "true" || (flag !== "false" && process.env.NODE_ENV !== "production");
  const expired = params.expired !== undefined;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:py-16">
        <div className="w-full max-w-[400px]">
          <div className="mb-6 flex flex-col items-center text-center">
            <span
              aria-hidden
              className="flex size-10 items-center justify-center rounded-lg bg-primary text-base font-bold tracking-tight text-primary-foreground shadow-sm"
            >
              M
            </span>
            <p className="mt-3 text-sm font-semibold tracking-[-0.01em] text-foreground">
              MiG <span className="font-medium text-muted-foreground">Payments</span>
            </p>
          </div>

          <div className="rounded-lg border border-border bg-card p-6 shadow-sm sm:p-8">
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-foreground">Sign in to MiG Payments</h1>
            <p className="mt-1.5 mb-6 text-[13px] leading-relaxed text-muted-foreground">
              Accounts staff only. Ask an admin if you need an account — there is no public sign-up.
            </p>
            {expired ? (
              <Alert variant="info" className="mb-5">
                <Clock />
                <AlertDescription className="text-foreground">Your session ended. Sign in again to continue.</AlertDescription>
              </Alert>
            ) : null}
            <LoginForm nextPath={safeNext(params.next)} />
          </div>

          {showDemo ? (
            <div className="mt-4 rounded-lg border border-dashed border-input bg-card/70 p-4 text-[13px]">
              <p className="font-medium text-foreground">Seeded demo sign-in</p>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                <li>Admin · admin@mig.example · Admin12345!</li>
                <li>Accounts Manager · manager@mig.example · MigDemo123!</li>
                <li>Accounts Staff · staff@mig.example · MigDemo123!</li>
                <li>Viewer · viewer@mig.example · MigDemo123!</li>
              </ul>
              <p className="mt-2 text-xs text-subtle-foreground">
                These accounts exist after `npm run db:seed`. Hide this panel with SHOW_DEMO_HINTS=false.
              </p>
            </div>
          ) : null}
        </div>
      </main>
      <footer className="px-4 pb-6 text-center text-xs text-subtle-foreground">
        Staffing and consulting · accounts workspace
      </footer>
    </div>
  );
}
