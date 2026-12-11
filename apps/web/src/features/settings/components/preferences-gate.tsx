import type { ReactNode } from "react";

import { ErrorState } from "@/components/feedback/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { usePreferences } from "@/features/settings/hooks/use-settings";

/** Renders its children once the account's preferences are here: a skeleton until then. */
export function PreferencesGate({ children }: { children: ReactNode }) {
  const preferences = usePreferences();
  if (preferences.isError && !preferences.data) {
    return (
      <ErrorState
        title="Couldn't load your preferences"
        error={preferences.error}
        onRetry={() => void preferences.refetch()}
      />
    );
  }
  return preferences.data ? children : <Skeleton className="h-64 rounded-xl" />;
}
