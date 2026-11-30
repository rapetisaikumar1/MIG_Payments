import { ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PageHeader } from "@/components/page-header";
import { PasswordChangeForm } from "./password-change-form";
import { homePathFor } from "@/lib/permissions";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Change password" };

export default async function AccountPasswordPage() {
  const user = await requirePageUser({ allowPasswordChange: true });
  return (
    <div className="w-full max-w-md">
      <PageHeader
        title="Change password"
        meta={<span className="break-all">Signed in as {user.email}</span>}
        description={
          user.mustChangePassword
            ? undefined
            : "Changing your password signs you out on every other device. You stay signed in here."
        }
      />
      {user.mustChangePassword ? (
        <Alert variant="warning" className="mb-5">
          <ShieldAlert />
          <AlertTitle>Choose a new password to continue</AlertTitle>
          <AlertDescription>
            Your password was set by an administrator. Pick one only you know before using MiG Payments.
          </AlertDescription>
        </Alert>
      ) : null}
      <PasswordChangeForm homePath={homePathFor(user)} required={user.mustChangePassword} />
    </div>
  );
}
