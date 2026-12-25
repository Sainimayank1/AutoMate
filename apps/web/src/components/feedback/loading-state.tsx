import { cn } from "cn";

import { DriveLoader } from "@/components/feedback/drive-loader";
import { Spinner } from "@/components/ui/spinner";

type LoadingStateProps = {
  label?: string;
  /** Fill the viewport with the driving car (the label is for screen readers), for app start-up and whole-page loads. */
  fullScreen?: boolean;
  className?: string;
};

export function LoadingState({ label = "Loading…", fullScreen, className }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground",
        fullScreen && "min-h-svh py-0",
        className,
      )}
    >
      {fullScreen ? <DriveLoader /> : <Spinner />}
      <span className={cn(fullScreen && "sr-only")}>{label}</span>
    </div>
  );
}
