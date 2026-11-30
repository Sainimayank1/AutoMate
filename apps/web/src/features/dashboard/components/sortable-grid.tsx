import type { DashboardWidget } from "@automate/shared";
import {
  type Announcements,
  closestCenter,
  type CollisionDetection,
  DndContext,
  DragOverlay,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  type Modifier,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { getEventCoordinates } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { WIDGETS } from "@/features/dashboard/widgets";

/** Sections don't shift while one is dragged: a line shows where it will land (Stitch). */
const stayPut = () => null;

/**
 * The lifted preview is centred under the pointer whatever the section's size, and where it is
 * decides the drop (the keyboard moves it from section to section instead).
 */
const underPointer: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  const at = activatorEvent && getEventCoordinates(activatorEvent);
  if (!at || !draggingNodeRect) return transform;
  return {
    ...transform,
    x: transform.x + at.x - draggingNodeRect.left - draggingNodeRect.width / 2,
    y: transform.y + at.y - draggingNodeRect.top - draggingNodeRect.height / 2,
  };
};

/** The section under the pointer; in a gap (or with the keyboard), the nearest one. */
const underOrNearest: CollisionDetection = (args) => {
  const under = pointerWithin(args);
  return under.length ? under : closestCenter(args);
};

const STEP: Record<string, -1 | 1> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };

/**
 * Arrow keys step through the order, the same places as the menu's Move up / Move down: up and
 * down to the section before or after, left and right too when it shares the row. The preview is
 * centred on that section, so that's where it drops. (dnd-kit's default picks by edge positions,
 * which a compact preview and sub-pixel widths sent to the wrong section.)
 */
const stepThrough =
  (ids: DashboardWidget[]): KeyboardCoordinateGetter =>
  (event, { context: { active, over, collisionRect, droppableRects } }) => {
    const by = STEP[event.code];
    if (!by || !active || !collisionRect) return undefined;
    event.preventDefault();
    const from = (over ?? active).id as DashboardWidget;
    const to = ids[ids.indexOf(from) + by];
    const here = droppableRects.get(from);
    const there = to && droppableRects.get(to);
    if (!here || !there) return undefined;
    if (event.code.endsWith("Left") || event.code.endsWith("Right")) {
      if (Math.abs(there.top - here.top) > 1) return undefined;
    }
    return {
      x: there.left + there.width / 2 - collisionRect.width / 2,
      y: there.top + there.height / 2 - collisionRect.height / 2,
    };
  };

const screenReaderInstructions = {
  draggable:
    "To move a section, press space or enter to pick it up, use the arrow keys to move it, then press space or enter to drop it. Escape cancels.",
};

/**
 * Edit mode's drag and drop (dnd-kit): sections are dragged by the whole card with a mouse, after
 * a long press on touch screens (a swipe still scrolls), or by their handle with the keyboard.
 * Each step is announced with the section's name and place.
 */
export function SortableGrid({
  ids,
  onDrop,
  onDragging,
  children,
}: {
  /** The shown sections, in order. */
  ids: DashboardWidget[];
  /** `id` was dropped where `over` is. */
  onDrop: (id: DashboardWidget, over: DashboardWidget) => void;
  /** A section was picked up, or put down (dropped or cancelled). */
  onDragging?: (dragging: boolean) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: stepThrough(ids) }),
  );
  const [active, setActiveState] = useState<DashboardWidget | null>(null);
  const setActive = (id: DashboardWidget | null) => {
    setActiveState(id);
    onDragging?.(id !== null);
  };
  // Over its own place at pick-up too: say nothing then, or "Picked up" would be cut off.
  const left = useRef(false);

  const label = (id: UniqueIdentifier) => WIDGETS[id as DashboardWidget].label;
  const place = (id: UniqueIdentifier) =>
    `position ${ids.indexOf(id as DashboardWidget) + 1} of ${ids.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      left.current = false;
      return `Picked up ${label(active.id)}, ${place(active.id)}.`;
    },
    onDragOver: ({ active, over }) => {
      if (!over) return `${label(active.id)} isn't over a place to drop.`;
      if (over.id === active.id) {
        return left.current ? `${label(active.id)} is back at ${place(active.id)}.` : undefined;
      }
      left.current = true;
      return `${label(active.id)} will go to ${place(over.id)}.`;
    },
    onDragEnd: ({ active, over }) =>
      over && over.id !== active.id
        ? `${label(active.id)} moved to ${place(over.id)}.`
        : `${label(active.id)} stayed at ${place(active.id)}.`,
    onDragCancel: ({ active }) =>
      `Move cancelled. ${label(active.id)} is back at ${place(active.id)}.`,
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={underOrNearest}
      modifiers={[underPointer]}
      accessibility={{ announcements, screenReaderInstructions }}
      onDragStart={(event) => setActive(event.active.id as DashboardWidget)}
      onDragEnd={(event) => {
        setActive(null);
        const over = event.over?.id;
        if (over && over !== event.active.id) {
          onDrop(event.active.id as DashboardWidget, over as DashboardWidget);
        }
      }}
      onDragCancel={() => setActive(null)}
    >
      <SortableContext items={ids} strategy={stayPut}>
        {children}
      </SortableContext>
      {/* Compact, not the section's size: a tall section would cover where it can go. */}
      <DragOverlay dropAnimation={null} zIndex={50} style={{ width: "auto", height: "auto" }}>
        {active && <DragPreview id={active} />}
      </DragOverlay>
    </DndContext>
  );
}

/** Stitch "Dashboard — Edit Mode": the section being dragged, lifted (overlay elevation). */
function DragPreview({ id }: { id: DashboardWidget }) {
  const { label, description, icon: Icon } = WIDGETS[id];
  return (
    <div className="flex w-72 max-w-[calc(100vw-2rem)] scale-[1.01] cursor-grabbing items-center gap-3 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg">
      <GripVertical className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
