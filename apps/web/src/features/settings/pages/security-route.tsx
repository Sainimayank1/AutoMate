import { useState } from "react";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { useLogout } from "@/features/auth/hooks/use-auth";
import { ChangePasswordDialog } from "@/features/settings/components/account-dialogs";
import { SecurityCard } from "@/features/settings/components/security-card";
import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";

/** `/settings/security`: the password, signed-in devices and signing out of them. */
export function Component() {
  const [dialog, setDialog] = useState<"password" | "everywhere" | null>(null);
  const logoutEverywhere = useLogout({ everywhere: true });
  return (
    <>
      <SettingsPageHeader id="security" />
      <SecurityCard
        onChangePassword={() => setDialog("password")}
        onSignOutEverywhere={() => setDialog("everywhere")}
      />
      {dialog === "password" && (
        <ChangePasswordDialog open onOpenChange={(open) => !open && setDialog(null)} />
      )}
      <ConfirmDialog
        open={dialog === "everywhere"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Sign out everywhere?"
        description="Every device signed in to your account, this one included, will need to log in again."
        confirmLabel="Sign out everywhere"
        onConfirm={() => logoutEverywhere.mutateAsync()}
      />
    </>
  );
}
