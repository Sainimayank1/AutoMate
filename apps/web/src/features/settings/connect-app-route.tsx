import { isPreselectedScope, type McpScope } from "@automate/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link2Off } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { TaskPage } from "@/components/layout/task-page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ScopeChecklist } from "@/features/settings/components/scope-checklist";
import { connectedAppsService } from "@/features/settings/services/connected-apps-service";
import { isRetryableError } from "@/lib/api-error";
import { useSessionStore } from "@/stores/session-store";
import { leaveTo } from "@/utils/leave-to";

/**
 * `/connect-app?client_id=…`: where an app sends the user to be let in (the OAuth authorization
 * page). Opening it gives nothing: the user picks what to allow. The app's name is only its own
 * claim, so the page shows where the answer goes, and changing records starts unticked, since apps
 * ask for everything there is.
 */
export function Component() {
  const [params] = useSearchParams();
  const asked = Object.fromEntries(params);
  const email = useSessionStore((state) => state.session?.user.email);
  const [picked, setPicked] = useState<McpScope[] | null>(null);
  const preview = useQuery({
    queryKey: ["settings", "connected-apps", "consent", asked],
    queryFn: () => connectedAppsService.preview(asked),
    gcTime: 0,
  });
  const app = preview.data;
  const chosen = picked ?? app?.scopes.filter(isPreselectedScope) ?? [];
  const approve = useMutation({
    mutationFn: () => connectedAppsService.approve(asked, chosen),
    onSuccess: ({ redirectUrl }) => leaveTo(redirectUrl),
  });
  const done = approve.isPending || approve.isSuccess;

  return (
    <TaskPage title="Connect an app" backTo="/dashboard" backLabel="Leave without connecting">
      <div className="mx-auto flex w-full max-w-lg flex-col gap-6 px-4 py-6">
        {preview.isError ? (
          isRetryableError(preview.error) ? (
            <ErrorState
              title="Couldn't open this request"
              error={preview.error}
              onRetry={() => void preview.refetch()}
            />
          ) : (
            <EmptyState
              className="rounded-xl border bg-card"
              icon={Link2Off}
              title="This app can't be connected"
              description="The request isn't complete or isn't for this server. Start again from the app."
              action={
                <Button asChild>
                  <Link to="/dashboard">Go to your dashboard</Link>
                </Button>
              }
            />
          )
        ) : !app ? (
          <Skeleton className="h-96 rounded-xl" />
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <h2 className="font-heading text-xl font-medium break-words">
                Let {app.appName} use your AutoMate?
              </h2>
              <p className="text-sm text-muted-foreground">
                Signed in as {email}. You&apos;ll be sent back to{" "}
                <strong className="font-medium break-all text-foreground">
                  {app.redirectHost}
                </strong>
                . Continue only if you started this and know that address: anyone can name an app
                anything.
              </p>
            </div>
            <Card className="px-4 py-4 sm:px-5">
              <ScopeChecklist offered={app.scopes} chosen={chosen} onChange={setPicked} />
            </Card>
            <p className="text-xs text-muted-foreground">
              This covers your vehicles and those shared with you, within your role on each. What
              the app reads leaves AutoMate and is handled under the app&apos;s own terms. Remove it
              any time in Settings, Connected apps.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={done} onClick={() => leaveTo(app.cancelUrl)}>
                Cancel
              </Button>
              <Button disabled={done || !chosen.length} onClick={() => approve.mutate()}>
                Allow access
              </Button>
            </div>
          </>
        )}
      </div>
    </TaskPage>
  );
}
