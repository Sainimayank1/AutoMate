import {
  type DashboardLayout,
  DashboardMetric,
  type DashboardOverview,
  type DashboardSection,
  DashboardWidget,
  DEFAULT_DASHBOARD_LAYOUT,
} from "@automate/shared";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Fuel, Gauge, Plus, SlidersHorizontal } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { Can } from "@/components/common/can";
import { FiguresAsOf } from "@/components/common/figures-as-of";
import { InstallHint } from "@/components/common/install-hint";
import { PageContainer } from "@/components/common/page-container";
import { VehicleImage } from "@/components/common/vehicle-image";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DashboardControls,
  DashboardTitle,
} from "@/features/dashboard/components/dashboard-header";
import { DrivingCard } from "@/features/dashboard/components/driving-card";
import { EditBar } from "@/features/dashboard/components/edit-bar";
import { EditableSection } from "@/features/dashboard/components/editable-section";
import { ExpiryCard } from "@/features/dashboard/components/expiry-card";
import { FuelSection } from "@/features/dashboard/components/fuel-section";
import { HiddenWidgets } from "@/features/dashboard/components/hidden-widgets";
import {
  MaintenanceCard,
  MaintenanceSetup,
} from "@/features/dashboard/components/maintenance-card";
import { MetricStrip } from "@/features/dashboard/components/metric-strip";
import { RecentActivity } from "@/features/dashboard/components/recent-activity";
import { SectionState } from "@/features/dashboard/components/section-state";
import { SmartInsights } from "@/features/dashboard/components/smart-insights";
import { SortableGrid } from "@/features/dashboard/components/sortable-grid";
import { SpendingSection } from "@/features/dashboard/components/spending-section";
import { StatusPanel } from "@/features/dashboard/components/status-panel";
import { VehicleHero } from "@/features/dashboard/components/vehicle-hero";
import { metricLabel } from "@/features/dashboard/constants";
import { dashboardKeys, useDashboardOverview } from "@/features/dashboard/hooks/use-dashboard";
import {
  useDashboardLayout,
  useLayoutEditor,
} from "@/features/dashboard/hooks/use-dashboard-layout";
import { useDashboardPeriod } from "@/features/dashboard/hooks/use-dashboard-period";
import { useSlideIntoPlace } from "@/features/dashboard/hooks/use-slide-into-place";
import {
  moveWidget,
  moveWidgetTo,
  setMetric,
  setWidgetVisible,
  shownIds,
} from "@/features/dashboard/layout-edits";
import {
  dragHandleId,
  editMenuId,
  FULL_ROW,
  gridSpans,
  showButtonId,
  WIDGETS,
} from "@/features/dashboard/widgets";
import { vehicleKeys } from "@/features/garage/hooks/use-vehicles";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";
import { distanceName, formatDateRange } from "@/utils/format";

const METRICS = Object.values(DashboardMetric);

/** After React re-renders: a moved, hidden or shown control would otherwise drop focus. */
const focusSoon = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

/**
 * `/dashboard` (Stitch "Dashboard — Desktop / Mobile"): the active vehicle over a period. Figures
 * come from `GET /dashboard/overview`; sections arrive phase by phase (docs/architecture/dashboard.md).
 * "Customise" arranges the sections in place (Stitch "Dashboard — Edit Mode").
 */
export function Component() {
  const queryClient = useQueryClient();
  const garage = useActiveVehicle();
  const period = useDashboardPeriod();
  const saved = useDashboardLayout();
  const editor = useLayoutEditor(saved.layout);
  const vehicleId = garage.activeVehicle?.id;
  const overview = useDashboardOverview(
    { vehicleId, period: period.period, from: period.from, to: period.to },
    { enabled: !!vehicleId },
  );
  // The vehicle went away (deleted or archived on another device): refresh the garage, and the
  // active vehicle falls back to the next one.
  const missing = overview.error?.status === 404;
  useEffect(() => {
    if (missing) void queryClient.invalidateQueries({ queryKey: vehicleKeys.all });
  }, [missing, queryClient]);

  // Edit mode: every change glides the sections to their new places, and Escape leaves unless a
  // section is being dragged (then it cancels the drag).
  const gridRef = useRef<HTMLDivElement>(null);
  const slide = useSlideIntoPlace(gridRef, shownIds(editor.layout).join());
  const change = (next: DashboardLayout) => {
    slide();
    editor.change(next);
  };
  const [dragging, setDragging] = useState(false);
  // Into edit mode: focus on its title, so screen readers hear where they are. Out: on Customise.
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editor.editing === wasEditing.current) return;
    wasEditing.current = editor.editing;
    focusSoon(editor.editing ? "dashboard-edit-title" : "dashboard-customise");
  }, [editor.editing]);

  const retry = () => void overview.refetch();

  if (garage.isPending) return <DashboardSkeleton />;
  if (garage.isError && !garage.data) {
    return (
      <PageContainer>
        <DashboardTitle />
        <ErrorState
          title="Couldn't load your garage"
          error={garage.error}
          onRetry={() => void garage.refetch()}
        />
      </PageContainer>
    );
  }
  if (!garage.activeVehicle) return <DashboardEmptyState />;

  return (
    <PageContainer>
      {editor.editing ? (
        <EditBar
          status={editor.status}
          leaving={editor.leaving}
          escapeLeaves={!dragging}
          onRetry={editor.retry}
          onReset={() => change(DEFAULT_DASHBOARD_LAYOUT)}
          onDone={editor.done}
          onDiscard={editor.discard}
        />
      ) : (
        <DashboardTitle>
          <DashboardControls
            vehicles={garage.vehicles}
            vehicleId={garage.activeVehicle.id}
            onVehicleChange={garage.setActiveVehicleId}
            period={period}
            shown={overview.data?.period}
            refreshing={overview.isFetching}
            onRefresh={() => void queryClient.invalidateQueries({ queryKey: dashboardKeys.all })}
          >
            <Button
              id="dashboard-customise"
              variant="outline"
              className="max-md:size-10 max-md:px-0"
              // Until the saved layout has loaded, editing would save the default over it.
              disabled={!saved.loaded || !overview.data}
              onClick={editor.start}
            >
              <SlidersHorizontal data-icon="inline-start" className="max-md:m-0" />
              <span className="max-md:sr-only">Customise</span>
            </Button>
          </DashboardControls>
        </DashboardTitle>
      )}
      <InstallHint />
      {overview.data && <FiguresAsOf updatedAt={overview.dataUpdatedAt} />}
      {overview.isError && !overview.data ? (
        <ErrorState
          title="Couldn't load the dashboard"
          error={overview.error}
          onRetry={() => void overview.refetch()}
        />
      ) : !overview.data || !saved.ready ? (
        <SectionsSkeleton />
      ) : (
        <div
          aria-busy={overview.isPlaceholderData}
          className={cn(
            "flex flex-col gap-4 transition-opacity md:gap-6",
            // The last period's figures stay until the new ones arrive: dimmed.
            overview.isPlaceholderData && "opacity-60",
          )}
        >
          {editor.editing && (
            <p className="-mb-2 text-sm text-muted-foreground md:-mb-4">
              Your vehicle and its status always stay at the top.
            </p>
          )}
          <div
            inert={editor.editing}
            className={cn("grid gap-4 md:gap-6 lg:grid-cols-12", editor.editing && "opacity-50")}
          >
            {/* min-w-0: truncated text mustn't widen the column past a 360px phone. */}
            <div className="min-w-0 lg:col-span-8">
              <VehicleHero vehicle={overview.data.vehicle} />
            </div>
            <div className="min-w-0 lg:col-span-4">
              <SectionState section={overview.data.status} onRetry={retry} className="h-full">
                {(status) => <StatusPanel status={status} vehicleId={overview.data.vehicle.id} />}
              </SectionState>
            </div>
          </div>
          <Sections
            overview={overview.data}
            layout={editor.layout}
            onRetry={retry}
            gridRef={gridRef}
            onChange={editor.editing ? change : undefined}
            onDragging={setDragging}
          />
        </div>
      )}
    </PageContainer>
  );
}

/**
 * The sections below the hero, in the user's order; hidden ones aren't rendered. Full sections
 * take a row; consecutive small cards share one. With `onChange` (edit mode) each section gets its
 * edit toolbar, and the hidden ones are listed after the grid.
 */
function Sections({
  overview,
  layout,
  onRetry,
  gridRef,
  onChange,
  onDragging,
}: {
  overview: DashboardOverview;
  layout: DashboardLayout;
  onRetry: () => void;
  gridRef: RefObject<HTMLDivElement | null>;
  onChange?: (next: DashboardLayout) => void;
  onDragging?: (dragging: boolean) => void;
}) {
  const [announcement, setAnnouncement] = useState("");
  const shown = shownIds(layout);
  // With no records at all, "No figures yet" in the key figures says what to add; while that
  // shows, the insights and fuel sections don't repeat it.
  const noFigures = overview.metrics.state === "empty" && shown.includes(DashboardWidget.METRICS);
  const range = formatDateRange(overview.period);
  const vehicleId = overview.vehicle.id;
  // null when a section has nothing to show: it's left out of the grid (a placeholder in edit mode).
  const section = <T,>(
    data: DashboardSection<T>,
    children: (data: T) => ReactNode,
    empty: ReactNode = null,
  ) =>
    data.state === "empty" && empty === null ? null : (
      <SectionState section={data} onRetry={onRetry} empty={empty}>
        {children}
      </SectionState>
    );
  const render: Record<DashboardWidget, ReactNode> = {
    metrics: section(
      overview.metrics,
      (metrics) => (
        <MetricStrip metrics={metrics} period={overview.period} shown={layout.metrics} />
      ),
      <NoFigures />,
    ),
    insights: noFigures
      ? null
      : section(overview.insights, (insights) => (
          <SmartInsights insights={insights} comparedWith={overview.period.previous} />
        )),
    spending: section(overview.spending, (spending) => (
      <SpendingSection spending={spending} period={overview.period} vehicleId={vehicleId} />
    )),
    fuel: section(
      overview.fuel,
      (fuel) => <FuelSection fuel={fuel} range={range} />,
      noFigures ? null : <NoFillUps />,
    ),
    maintenance: section(
      overview.maintenance,
      (maintenance) => <MaintenanceCard maintenance={maintenance} vehicleId={vehicleId} />,
      <MaintenanceSetup />,
    ),
    expiries: section(overview.expiries, (items) => <ExpiryCard items={items} />),
    driving: section(overview.driving, (driving) => (
      <DrivingCard driving={driving} range={range} vehicleId={vehicleId} />
    )),
    activity: <RecentActivity key={vehicleId} vehicleId={vehicleId} />,
  };
  const placed = onChange ? shown : shown.filter((id) => render[id] !== null);
  const spans = gridSpans(placed);

  const move = (id: DashboardWidget, by: -1 | 1) => {
    const next = moveWidget(layout, id, by);
    if (next === layout || !onChange) return;
    onChange(next);
    const order = shownIds(next);
    setAnnouncement(
      `${WIDGETS[id].label} moved to position ${order.indexOf(id) + 1} of ${order.length}`,
    );
    focusSoon(editMenuId(id));
  };
  // A drop is announced by the drag and drop itself; React moves the section, so focus goes back.
  const drop = (id: DashboardWidget, over: DashboardWidget) => {
    onChange?.(moveWidgetTo(layout, id, over));
    focusSoon(dragHandleId(id));
  };
  const setVisible = (id: DashboardWidget, visible: boolean) => {
    onChange?.(setWidgetVisible(layout, id, visible));
    setAnnouncement(`${WIDGETS[id].label} ${visible ? "shown" : "hidden"}`);
    // Hidden: to its Show button, to undo. Shown: to its menu, back in the grid.
    focusSoon(visible ? editMenuId(id) : showButtonId(id));
  };
  const metricsMenu = (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Key figures to show</DropdownMenuLabel>
      {METRICS.map((metric) => {
        const checked = layout.metrics.includes(metric);
        // The last one can't go (the strip needs a figure). aria-disabled, not disabled: it stays
        // reachable by keyboard and says why.
        const last = checked && layout.metrics.length === 1;
        return (
          <DropdownMenuCheckboxItem
            key={metric}
            checked={checked}
            aria-disabled={last || undefined}
            className="aria-disabled:opacity-50"
            // Stay open to choose several.
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(on) =>
              last
                ? setAnnouncement("At least one key figure stays on the dashboard.")
                : onChange?.(setMetric(layout, metric, on))
            }
          >
            {metricLabel(metric)}
          </DropdownMenuCheckboxItem>
        );
      })}
    </>
  );

  const grid = placed.length ? (
    <div ref={gridRef} className="grid gap-4 md:gap-6 lg:grid-cols-6">
      {placed.map((id, index) => (
        <div key={id} data-slide={id} className={cn("min-w-0 *:h-full", spans.get(id))}>
          {onChange ? (
            <EditableSection
              widget={WIDGETS[id]}
              position={index + 1}
              count={placed.length}
              inRow={spans.get(id) !== FULL_ROW}
              onMove={(by) => move(id, by)}
              onHide={() => setVisible(id, false)}
              menu={id === DashboardWidget.METRICS ? metricsMenu : undefined}
            >
              {render[id] ?? <NothingYet />}
            </EditableSection>
          ) : (
            render[id]
          )}
        </div>
      ))}
    </div>
  ) : (
    <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
      {onChange
        ? "Every section is hidden. Show one from the list below."
        : "Every section is hidden. Use Customise to show them again."}
    </p>
  );
  if (!onChange) return grid;
  return (
    <>
      {placed.length ? (
        <SortableGrid ids={placed} onDrop={drop} onDragging={onDragging}>
          {grid}
        </SortableGrid>
      ) : (
        grid
      )}
      <HiddenWidgets
        hidden={layout.widgets.filter((widget) => !widget.visible).map(({ id }) => WIDGETS[id])}
        onShow={(id) => setVisible(id, true)}
      />
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  );
}

/** Edit mode, for a section with nothing to show yet: it still has a place to arrange. */
function NothingYet() {
  return (
    <p className="flex min-h-24 items-center justify-center rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
      Nothing to show yet. It appears once this vehicle has records for it.
    </p>
  );
}

/** The vehicle has no fill-up or expense yet: nothing to add up. */
function NoFigures() {
  return (
    <EmptyState
      className="rounded-xl border border-dashed"
      icon={Gauge}
      title="No figures yet"
      description="Log a fill-up or an expense for this vehicle to see what it costs to run."
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Can to="fuel.create">
            <Button asChild>
              <Link to="/fuel/new">Add fuel</Link>
            </Button>
          </Can>
          <Can to="expense.create">
            <Button asChild variant="outline">
              <Link to="/expenses/new">Add expense</Link>
            </Button>
          </Can>
        </div>
      }
    />
  );
}

/** Expenses but no fill-up yet: mileage needs fill-ups. */
function NoFillUps() {
  return (
    <EmptyState
      className="rounded-xl border border-dashed"
      icon={Fuel}
      title="No fill-ups yet"
      description={`Log fill-ups (fill to full when you can) to see mileage and what fuel costs per ${distanceName()}.`}
      action={
        <Can to="fuel.create">
          <Button asChild>
            <Link to="/fuel/new">Add fuel</Link>
          </Button>
        </Can>
      }
    />
  );
}

/** Stitch "Dashboard — Empty State": no vehicle yet. */
function DashboardEmptyState() {
  return (
    <PageContainer>
      <DashboardTitle />
      <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-6 rounded-xl border border-dashed bg-card p-6 text-center sm:p-10">
        <VehicleImage
          make=""
          model=""
          showLabel={false}
          className="h-32 w-56 max-w-full rounded-xl border"
        />
        <div className="flex max-w-md flex-col gap-2">
          <h2 className="font-heading text-xl font-medium">Add your first vehicle</h2>
          <p className="text-sm text-muted-foreground">
            Your dashboard fills in as you log fill-ups and expenses for it.
          </p>
        </div>
        <Button asChild>
          <Link to="/garage/new">
            <Plus data-icon="inline-start" />
            Add vehicle
          </Link>
        </Button>
      </div>
    </PageContainer>
  );
}

/** The page while the garage loads: shaped like the dashboard, so nothing jumps. */
function DashboardSkeleton() {
  return (
    <PageContainer aria-busy>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-56" />
        </div>
        <Skeleton className="h-9 w-full sm:w-96" />
      </div>
      <SectionsSkeleton />
    </PageContainer>
  );
}

/** Hero and status side by side, then the metric strip, at about their real heights. */
function SectionsSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-6">
      <span className="sr-only">Loading the dashboard…</span>
      <div aria-hidden className="grid gap-6 lg:grid-cols-12">
        <Skeleton className="h-[30rem] rounded-xl lg:col-span-8 lg:h-[34rem]" />
        <Skeleton className="h-96 rounded-xl lg:col-span-4 lg:h-[34rem]" />
      </div>
      <div aria-hidden className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-32 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
