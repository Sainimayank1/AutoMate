import { Check, CircleAlert } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { SaveStatus } from "@/features/dashboard/hooks/use-dashboard-layout";

/**
 * Stitch "Dashboard — Edit Mode — Desktop / Mobile": replaces the title row while the dashboard is
 * being arranged. Changes save as they're made, so there is no Save button: a quiet status says
 * whether the last one reached the account.
 */
export function EditBar({
  status,
  onRetry,
  onReset,
  onDone,
}: {
  status: SaveStatus;
  onRetry: () => void;
  onReset: () => void;
  onDone: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  // The dialog has no trigger to hand focus back to: back to Reset layout.
  const confirm = (open: boolean) => {
    setConfirming(open);
    if (!open)
      requestAnimationFrame(() => document.getElementById("dashboard-edit-reset")?.focus());
  };
  return (
    <section
      aria-labelledby="dashboard-edit-title"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border bg-card px-4 py-3.5 sm:px-5 sm:py-4"
    >
      <div className="min-w-0">
        <h1
          id="dashboard-edit-title"
          // Focused on entering edit mode, so screen readers hear where they are.
          tabIndex={-1}
          className="font-heading outline-none text-xl font-medium sm:text-2xl"
        >
          Arrange your dashboard
        </h1>
        <p className="mt-0.5 text-sm text-pretty text-muted-foreground">
          Switch a section off to hide it, or use its menu to move it.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
        <p
          role="status"
          className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground max-sm:mr-auto"
        >
          {status === "saving" ? (
            <>
              <Spinner className="size-3.5" />
              Saving…
            </>
          ) : status === "error" ? (
            <>
              <CircleAlert className="size-3.5 text-warning" aria-hidden />
              Couldn't save
              <span aria-hidden>·</span>
              <Button
                variant="link"
                className="h-auto p-0 text-xs font-medium text-foreground"
                onClick={onRetry}
              >
                Retry
              </Button>
            </>
          ) : (
            <>
              <Check className="size-3.5" aria-hidden />
              Saved
            </>
          )}
        </p>
        <Button
          id="dashboard-edit-reset"
          variant="ghost"
          className="max-md:h-10"
          onClick={() => setConfirming(true)}
        >
          Reset layout
        </Button>
        <Button id="dashboard-edit-done" className="max-md:h-10" onClick={onDone}>
          Done
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={confirm}
        title="Reset the dashboard layout?"
        description="Every section is shown again in the original order, with all key figures. Your records aren't affected."
        confirmLabel="Reset layout"
        onConfirm={onReset}
      />
    </section>
  );
}
