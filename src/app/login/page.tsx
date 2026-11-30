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
      <main className="flex flex-1 justify-center px-4 pt-[12vh] pb-10 max-sm:pt-12">
        <div className="w-full max-w-[380px]">
          <p className="mb-5 flex items-center gap-2">
            <span
              aria-hidden
              className="flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-primary text-[11px] leading-none font-semibold text-primary-foreground"
            >
              M
            </span>
            <span className="text-[13px] font-semibold text-foreground">
              MiG <span className="font-normal text-muted-foreground">Payments</span>
            </span>
          </p>

          <div className="rounded-lg border border-border bg-card p-6">
            <h1 className="text-lg leading-7 font-semibold tracking-[-0.012em] text-foreground">Sign in to MiG Payments</h1>
            <p className="mt-1 mb-5 text-[13px] leading-5 text-muted-foreground">
              Accounts staff only. Ask an admin if you need an account — there is no public sign-up.
            </p>
            {expired ? (
              <Alert variant="info" className="mb-4">
                <Clock />
                <AlertDescription className="text-foreground">Your session ended. Sign in again to continue.</AlertDescription>
              </Alert>
            ) : null}
            <LoginForm nextPath={safeNext(params.next)} />
          </div>

          {showDemo ? (
            <div className="mt-6 px-1 text-xs leading-5 text-muted-foreground">
              <p className="font-medium text-foreground">Seeded demo sign-in</p>
              <ul className="mt-1">
                <li>Admin · admin@mig.example · Admin12345!</li>
                <li>Accounts Manager · manager@mig.example · MigDemo123!</li>
                <li>Accounts Staff · staff@mig.example · MigDemo123!</li>
                <li>Viewer · viewer@mig.example · MigDemo123!</li>
              </ul>
              <p className="mt-1.5">
                These accounts exist after `npm run db:seed`. Hide this panel with SHOW_DEMO_HINTS=false.
              </p>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
