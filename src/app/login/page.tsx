import { Clock } from "lucide-react";
import { LoginForm } from "@/components/login-form";
import { safeNextPath as safeNext } from "@/lib/safe-redirect";
import { firstParam, type SearchParamValue } from "@/lib/search-params";
import { Alert, AlertDescription } from "@/components/ui/alert";
import Image from "next/image";
import migLogo from "@/assets/mig-logo.png";

export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: SearchParamValue; expired?: SearchParamValue }>;
}) {
  const params = await searchParams;
  const flag = process.env.SHOW_DEMO_HINTS;
  const showDemo = flag === "true" || (flag !== "false" && process.env.NODE_ENV !== "production");
  const expired = params.expired !== undefined;

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <main className="flex flex-1 items-center justify-center px-5 py-12 sm:py-16">
        <div className="w-full max-w-[400px] -translate-y-[4vh] max-sm:translate-y-0">
          <div className="mb-8 flex flex-col items-center text-center">
            <Image src={migLogo} alt="MiG — Maverick Innogarage" priority className="h-12 w-auto" />
            <h1 className="mt-8 text-[22px] leading-7 font-semibold tracking-[-0.018em] text-foreground">
              Sign in to MiG Payments
            </h1>
            <p className="mt-2 max-w-[340px] text-sm leading-5 text-muted-foreground">
              Accounts staff only. Ask an admin if you need an account — there is no public sign-up.
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-6 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_12px_32px_-12px_rgb(16_24_40/0.14)] sm:p-7">
            {expired ? (
              <Alert variant="info" className="mb-5">
                <Clock />
                <AlertDescription className="text-foreground">Your session ended. Sign in again to continue.</AlertDescription>
              </Alert>
            ) : null}
            <LoginForm nextPath={safeNext(firstParam(params.next))} />
          </div>

          {showDemo ? (
            <div className="mt-6 rounded-lg bg-muted/60 px-4 py-3 text-xs leading-5 text-muted-foreground">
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
