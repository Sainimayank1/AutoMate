import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSignOut } from "@/features/auth/hooks/use-sign-out";
import {
  ChangeEmailDialog,
  DeleteAccountDialog,
  EditProfileDialog,
} from "@/features/settings/components/account-dialogs";
import { ProfileCard } from "@/features/settings/components/profile-card";
import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";
import { SettingRow, SettingsSection } from "@/features/settings/components/settings-rows";
import { useSessionStore } from "@/stores/session-store";

/**
 * `/settings/account`: the profile and photo, signing out of this device, and deleting the account
 * in a danger zone of its own (signing out isn't destructive, so it's no longer beside it).
 */
export function Component() {
  const user = useSessionStore((state) => state.session?.user);
  const [dialog, setDialog] = useState<"profile" | "email" | "delete" | null>(null);
  const { signOut, pending, dialog: signOutDialog } = useSignOut();
  if (!user) return null;
  const close = (open: boolean) => !open && setDialog(null);
  return (
    <>
      <SettingsPageHeader id="account" />
      <ProfileCard onEdit={() => setDialog("profile")} onChangeEmail={() => setDialog("email")} />
      <SettingsSection>
        <SettingRow
          id="sign-out"
          title="Sign out"
          description="Sign out of AutoMate on this device. Other devices stay signed in."
          control={
            <Button variant="outline" onClick={signOut} disabled={pending}>
              Sign out
            </Button>
          }
        />
      </SettingsSection>
      <Card id="delete-account" className="ring-destructive/40">
        <CardHeader className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <CardTitle role="heading" aria-level={2} className="text-destructive">
              Delete account
            </CardTitle>
            <CardDescription>Your account and everything in it, for good</CardDescription>
          </div>
          <Button variant="destructive" onClick={() => setDialog("delete")}>
            Delete account
          </Button>
        </CardHeader>
      </Card>

      {dialog === "profile" && <EditProfileDialog user={user} open onOpenChange={close} />}
      {dialog === "email" && <ChangeEmailDialog open onOpenChange={close} />}
      {dialog === "delete" && <DeleteAccountDialog open onOpenChange={close} />}
      {signOutDialog}
    </>
  );
}
