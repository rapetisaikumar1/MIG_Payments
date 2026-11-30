import { KeyRound, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PageHeader } from "@/components/page-header";
import { PasswordChangeForm } from "./password-change-form";
import { homePathFor } from "@/lib/permissions";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Change password" };

export default async function AccountPasswordPage() {
  const user = await requirePageUser({ allowPasswordChange: true });
  return (
    <div className="mx-auto w-full max-w-md sm:pt-4">
      <PageHeader
        eyebrow="Your account"
        title="Change password"
        description={`Signed in as ${user.email}.`}
      />
      {user.mustChangePassword ? (
        <Alert variant="warning" className="mb-4">
          <ShieldAlert />
          <AlertTitle>Choose a new password to continue</AlertTitle>
          <AlertDescription>
            Your password was set by an administrator. Pick one only you know before using MiG Payments.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert variant="default" className="mb-4">
          <KeyRound />
          <AlertDescription>Changing your password signs you out on every other device. You stay signed in here.</AlertDescription>
        </Alert>
      )}
      <PasswordChangeForm homePath={homePathFor(user)} required={user.mustChangePassword} />
    </div>
  );
}
