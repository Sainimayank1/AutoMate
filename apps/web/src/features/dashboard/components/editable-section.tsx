import { ArrowDown, ArrowUp, EyeOff, MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { editMenuId, type WidgetDefinition } from "@/features/dashboard/widgets";

/**
 * A section in edit mode (Stitch "Dashboard — Edit Mode"): a dashed outline around the section,
 * with a slim toolbar on its top edge (name, show/hide switch and a menu to move or hide it).
 * The section itself stays readable but inert, so arranging never opens a record.
 *
 * Deviations from Stitch, for accessibility: the switch and menu are 40px touch targets on phones,
 * and the toolbar sits above the section's own card instead of replacing its header. The drag
 * handle arrives with drag and drop (phase 2).
 */
export function EditableSection({
  widget,
  position,
  count,
  onMove,
  onHide,
  menu,
  children,
}: {
  widget: WidgetDefinition;
  /** 1-based place among the shown sections. */
  position: number;
  count: number;
  onMove: (by: -1 | 1) => void;
  onHide: () => void;
  /** Extra menu items for this section (the key figures to show). */
  menu?: ReactNode;
  children: ReactNode;
}) {
  const { id, label, icon: Icon } = widget;
  return (
    <div
      role="group"
      aria-labelledby={`dashboard-edit-${id}-title`}
      className="flex h-full min-w-0 flex-col gap-1.5 rounded-2xl border border-dashed border-input p-1.5"
    >
      <div className="flex items-center justify-between gap-2 pl-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span id={`dashboard-edit-${id}-title`} className="truncate text-sm font-medium">
            {label}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {/* The label widens the switch's touch target to 40px on phones. */}
          <label className="flex items-center justify-center max-md:size-10 md:px-1.5">
            <Switch
              id={`dashboard-edit-${id}-switch`}
              checked
              aria-label={`Show ${label}`}
              onCheckedChange={(on) => !on && onHide()}
            />
          </label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                id={editMenuId(id)}
                variant="ghost"
                size="icon-sm"
                className="max-md:size-10"
                aria-label={`More options for ${label}`}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem disabled={position === 1} onSelect={() => onMove(-1)}>
                <ArrowUp />
                Move up
              </DropdownMenuItem>
              <DropdownMenuItem disabled={position === count} onSelect={() => onMove(1)}>
                <ArrowDown />
                Move down
              </DropdownMenuItem>
              {menu}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onHide}>
                <EyeOff />
                Hide
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div inert className="min-w-0 flex-1 *:h-full">
        {children}
      </div>
    </div>
  );
}
