import type { DashboardWidget } from "@automate/shared";

import { Button } from "@/components/ui/button";
import { showButtonId, type WidgetDefinition } from "@/features/dashboard/widgets";

/**
 * Edit mode's "Hidden sections" tray, after the grid: each hidden section with a button to show
 * it again. Hiding never deletes anything: a section comes back where it was in the order.
 * Built from the brief for Stitch "Dashboard — Edit Mode" (the generated screen left the tray out).
 */
export function HiddenWidgets({
  hidden,
  onShow,
}: {
  hidden: WidgetDefinition[];
  onShow: (id: DashboardWidget) => void;
}) {
  if (!hidden.length) return null;
  return (
    <section
      aria-labelledby="dashboard-hidden-title"
      className="flex flex-col gap-3 rounded-xl border bg-elevated p-4"
    >
      <div>
        <h2 id="dashboard-hidden-title" className="text-sm font-medium">
          Hidden sections
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Show one to put it back where it was.
        </p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {hidden.map(({ id, label, icon: Icon }) => (
          <li
            key={id}
            className="inline-flex items-center gap-2 rounded-lg border bg-card py-1 pr-1 pl-2.5 text-sm"
          >
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            {label}
            <Button
              id={showButtonId(id)}
              variant="ghost"
              size="sm"
              className="max-md:h-10"
              aria-label={`Show ${label}`}
              onClick={() => onShow(id)}
            >
              Show
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
