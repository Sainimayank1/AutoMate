import { useSortable } from "@dnd-kit/sortable";
import { cn } from "cn";
import { ArrowDown, ArrowUp, EyeOff, GripVertical, MoreHorizontal } from "lucide-react";
import type { ReactNode, SyntheticEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { dragHandleId, editMenuId, type WidgetDefinition } from "@/features/dashboard/widgets";

/** The switch and menu are pressed, not dragged: their presses don't reach the drag sensors. */
const keepPress = (event: SyntheticEvent) => event.stopPropagation();

/**
 * A section in edit mode (Stitch "Dashboard — Edit Mode"): a dashed outline around the section,
 * with a slim toolbar on its top edge (drag handle, name, show/hide switch and a menu to move or
 * hide it). The whole card drags (see `SortableGrid`); the handle is the keyboard's way in. The
 * section itself stays readable but inert, so arranging never opens a record.
 *
 * It wiggles very slightly while the dashboard is being arranged, like a home screen.
 *
 * Deviations from Stitch, for accessibility: the handle, switch and menu are 40px touch targets
 * on phones, and the toolbar sits above the section's own card instead of replacing its header.
 */
export function EditableSection({
  widget,
  position,
  count,
  inRow,
  onMove,
  onHide,
  menu,
  children,
}: {
  widget: WidgetDefinition;
  /** 1-based place among the shown sections. */
  position: number;
  count: number;
  /** Shares its row with other small cards on wide screens: the drop line runs beside it. */
  inRow: boolean;
  onMove: (by: -1 | 1) => void;
  onHide: () => void;
  /** Extra menu items for this section (the key figures to show). */
  menu?: ReactNode;
  children: ReactNode;
}) {
  const { id, label, icon: Icon } = widget;
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    isDragging,
    isOver,
    active,
    activeIndex,
    index,
  } = useSortable({ id });
  // Where the dragged section would land: in the gap before or after this one.
  const drop = isOver && !isDragging ? (activeIndex < index ? "after" : "before") : null;
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-labelledby={`dashboard-edit-${id}-title`}
      {...listeners}
      // Out of step with its neighbours, so the sections don't sway as one.
      style={{ animationDelay: `-${(position * 190) % 500}ms` }}
      className={cn(
        "relative flex h-full min-w-0 cursor-grab touch-manipulation flex-col gap-1.5 rounded-2xl border border-dashed border-input p-1.5 transition-opacity select-none [-webkit-touch-callout:none]",
        // The edit-mode wiggle (±0.3°): still under the pointer or keyboard focus and while
        // anything is dragged, off with reduced motion.
        !active && "motion-safe:[&:not(:hover):not(:focus-within)]:animate-wiggle",
        // The original stays put, faded, while its lifted copy moves.
        isDragging && "opacity-40",
      )}
    >
      {drop && <DropLine side={drop} inRow={inRow} />}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Button
            ref={setActivatorNodeRef}
            id={dragHandleId(id)}
            variant="ghost"
            size="icon-sm"
            className="cursor-grab max-md:size-10"
            {...attributes}
            aria-label={`Move ${label}`}
          >
            <GripVertical />
          </Button>
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span id={`dashboard-edit-${id}-title`} className="truncate text-sm font-medium">
            {label}
          </span>
        </div>
        <div
          className="flex shrink-0 cursor-default items-center gap-0.5"
          onMouseDown={keepPress}
          onTouchStart={keepPress}
        >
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

/**
 * Stitch's drop indicator: a 2px line with a dot at each end, centred in the grid gap. Beside a
 * small card that shares its row (wide screens) it runs down the gap instead of across.
 */
function DropLine({ side, inRow }: { side: "before" | "after"; inRow: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0 flex h-2 items-center",
        side === "before" ? "-top-3 md:-top-4" : "-bottom-3 md:-bottom-4",
        inRow && "lg:inset-x-auto lg:inset-y-0 lg:h-auto lg:w-2 lg:flex-col",
        inRow && (side === "before" ? "lg:-left-4" : "lg:-right-4"),
      )}
    >
      <span className="size-2 shrink-0 rounded-full bg-primary" />
      <span className={cn("h-0.5 flex-1 bg-primary", inRow && "lg:h-auto lg:w-0.5")} />
      <span className="size-2 shrink-0 rounded-full bg-primary" />
    </span>
  );
}
