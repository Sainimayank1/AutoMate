import { type DashboardLayout, DashboardMetric, type DashboardWidget } from "@automate/shared";

const METRICS = Object.values(DashboardMetric);

/**
 * Puts a section where another one is, as a drop does: after it when moving down, before it when
 * moving up. Hidden sections keep their place in the order, so showing one puts it back where it
 * was. Returns the layout unchanged when there's nothing to move.
 */
export function moveWidgetTo(
  layout: DashboardLayout,
  id: DashboardWidget,
  over: DashboardWidget,
): DashboardLayout {
  const widgets = [...layout.widgets];
  const from = widgets.findIndex((widget) => widget.id === id);
  const to = widgets.findIndex((widget) => widget.id === over);
  if (from < 0 || to < 0 || from === to) return layout;
  const [moved] = widgets.splice(from, 1);
  widgets.splice(to, 0, moved!);
  return { ...layout, widgets };
}

/** Moves a shown section one place among the shown ones (the menu's Move up / Move down). */
export function moveWidget(
  layout: DashboardLayout,
  id: DashboardWidget,
  by: -1 | 1,
): DashboardLayout {
  const shown = shownIds(layout);
  const at = shown.indexOf(id);
  const over = at < 0 ? undefined : shown[at + by];
  return over ? moveWidgetTo(layout, id, over) : layout;
}

export function setWidgetVisible(
  layout: DashboardLayout,
  id: DashboardWidget,
  visible: boolean,
): DashboardLayout {
  return {
    ...layout,
    widgets: layout.widgets.map((widget) => (widget.id === id ? { ...widget, visible } : widget)),
  };
}

/** Key figures stay in their fixed order; the last one can't be turned off. */
export function setMetric(
  layout: DashboardLayout,
  metric: DashboardMetric,
  on: boolean,
): DashboardLayout {
  const chosen = on ? [...layout.metrics, metric] : layout.metrics.filter((m) => m !== metric);
  if (!chosen.length) return layout;
  return { ...layout, metrics: METRICS.filter((m) => chosen.includes(m)) };
}

/** The shown sections, in order. */
export const shownIds = (layout: DashboardLayout) =>
  layout.widgets.filter((widget) => widget.visible).map((widget) => widget.id);
