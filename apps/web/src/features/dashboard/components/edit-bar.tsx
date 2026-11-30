import { Check, CircleAlert } from "lucide-react";
import { useEffect, useState } from "react";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { SaveStatus } from "@/features/dashboard/hooks/use-dashboard-layout";

/** The dialogs have no trigger to hand focus back to: back to the button that opened them. */
const refocus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

/**
 * Stitch "Dashboard — Edit Mode — Desktop / Mobile": replaces the title row while the dashboard is
 * being arranged. Changes save as they're made, so there is no Save button: a quiet status says
 * whether the last one reached the account. Done (or Escape) waits for a save on its way, and asks
 * before leaving a change that couldn't be saved.
 */
export function EditBar({
  status,
  leaving,
  escapeLeaves,
  onRetry,
  onReset,
  onDone,
  onDiscard,
}: {
  status: SaveStatus;
  /** Done was pressed and the last change is still saving. */
  leaving: boolean;
  /** Off while a section is dragged: Escape cancels the drag instead. */
  escapeLeaves: boolean;
  onRetry: () => void;
  onReset: () => void;
  onDone: () => void;
  onDiscard: () => void;
}) {
  const [resetting, setResetting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const leave = () => (status === "error" ? setDiscarding(true) : onDone());

  useEffect(() => {
    if (!escapeLeaves) return;
    // On window, so an open menu or dialog closes first (it marks the Escape as handled).
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) leave();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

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
          className="font-heading text-xl font-medium outline-none sm:text-2xl"
        >
          Arrange your dashboard
        </h1>
        <p className="mt-0.5 text-sm text-pretty text-muted-foreground">
          Drag a section to move it. Switch it off to hide it.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
        <p
          role="status"
          className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground max-sm:mr-auto"
        >
          {status === "saving" ? (
            <>
              <Spinner className="size-3.5" aria-hidden />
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
          onClick={() => setResetting(true)}
        >
          Reset layout
        </Button>
        <Button
          id="dashboard-edit-done"
          className="aria-disabled:opacity-70 max-md:h-10"
          // aria-disabled, not disabled: the button keeps focus while the last change saves.
          aria-disabled={leaving}
          onClick={() => !leaving && leave()}
        >
          {/* The text says it: the spinner's own "Loading" would rename the button. */}
          {leaving && <Spinner data-icon="inline-start" aria-hidden />}
          Done
        </Button>
      </div>
      <ConfirmDialog
        open={resetting}
        onOpenChange={(open) => {
          setResetting(open);
          if (!open) refocus("dashboard-edit-reset");
        }}
        title="Reset the dashboard layout?"
        description="Every section is shown again in the original order, with all key figures. Your records aren't affected."
        confirmLabel="Reset layout"
        onConfirm={onReset}
      />
      <ConfirmDialog
        open={discarding}
        onOpenChange={(open) => {
          setDiscarding(open);
          if (!open) refocus("dashboard-edit-done");
        }}
        title="Leave without your latest change?"
        description="It couldn't be saved. Leave and the dashboard goes back to the layout saved on your account, or keep editing and retry."
        confirmLabel="Leave without saving"
        cancelLabel="Keep editing"
        destructive
        onConfirm={onDiscard}
      />
    </section>
  );
}
