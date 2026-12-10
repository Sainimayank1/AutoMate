import { CloudOff, RotateCw, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/feedback/empty-state";
import { Button } from "@/components/ui/button";
import { isNoAnswer, normalizeApiError } from "@/lib/api-error";
import { useConnectivityStore } from "@/stores/connectivity-store";

type ErrorStateProps = {
  title?: string;
  /** Any thrown value; only its user-safe message is shown. */
  error?: unknown;
  onRetry?: () => void;
  className?: string;
};

export function ErrorState({
  title = "Something went wrong",
  error,
  onRetry,
  className,
}: ErrorStateProps) {
  const connectivity = useConnectivityStore((state) => state.status);
  // Offline support: nothing kept on this device for this view (offline.md §5).
  const unsaved = connectivity !== "online" && isNoAnswer(error);
  return (
    <EmptyState
      className={className}
      icon={unsaved ? CloudOff : TriangleAlert}
      title={unsaved ? "Not available offline" : title}
      description={
        unsaved
          ? connectivity === "offline"
            ? "This hasn't been saved on this device yet. It loads by itself when you're back online."
            : "AutoMate can't be reached right now, and this hasn't been saved on this device yet. It loads by itself once AutoMate answers."
          : normalizeApiError(error).message
      }
      action={
        onRetry && (
          <Button variant="outline" onClick={onRetry}>
            <RotateCw data-icon="inline-start" />
            Try again
          </Button>
        )
      }
    />
  );
}
