import { DEFAULT_DASHBOARD_LAYOUT } from "@automate/shared";
import { describe, expect, it } from "vitest";

import { moveWidget, moveWidgetTo, setMetric, setWidgetVisible, shownIds } from "./layout-edits";
import { gridSpans } from "./widgets";

const ids = (layout: typeof DEFAULT_DASHBOARD_LAYOUT) => layout.widgets.map((widget) => widget.id);

describe("dashboard layout edits", () => {
  it("moves a section past hidden ones, which keep their place", () => {
    const hidden = setWidgetVisible(DEFAULT_DASHBOARD_LAYOUT, "spending", false);
    const moved = moveWidget(hidden, "fuel", -1);
    expect(shownIds(moved)).toEqual([
      "metrics",
      "fuel",
      "insights",
      "maintenance",
      "expiries",
      "driving",
      "activity",
    ]);
    // Spending comes back right where it was when shown again.
    expect(ids(setWidgetVisible(moved, "spending", true)).indexOf("spending")).toBe(3);
  });

  it("leaves the layout alone at either end", () => {
    expect(moveWidget(DEFAULT_DASHBOARD_LAYOUT, "metrics", -1)).toBe(DEFAULT_DASHBOARD_LAYOUT);
    expect(moveWidget(DEFAULT_DASHBOARD_LAYOUT, "activity", 1)).toBe(DEFAULT_DASHBOARD_LAYOUT);
  });

  it("drops a section after the one it's over when moving down, before it when moving up", () => {
    const hidden = setWidgetVisible(DEFAULT_DASHBOARD_LAYOUT, "fuel", false);
    const down = moveWidgetTo(hidden, "insights", "maintenance");
    expect(ids(down)).toEqual([
      "metrics",
      "spending",
      "fuel",
      "maintenance",
      "insights",
      "expiries",
      "driving",
      "activity",
    ]);
    const up = moveWidgetTo(down, "activity", "spending");
    expect(shownIds(up).slice(0, 3)).toEqual(["metrics", "activity", "spending"]);
    expect(moveWidgetTo(hidden, "spending", "spending")).toBe(hidden);
  });

  it("keeps key figures in their fixed order and never empty", () => {
    const one = { ...DEFAULT_DASHBOARD_LAYOUT, metrics: ["distance" as const] };
    expect(setMetric(one, "spent", true).metrics).toEqual(["spent", "distance"]);
    expect(setMetric(one, "distance", false)).toBe(one);
  });
});

describe("gridSpans", () => {
  it("puts consecutive small cards in one row, full sections alone", () => {
    const spans = gridSpans(["metrics", "maintenance", "expiries", "driving", "activity"]);
    expect(spans.get("metrics")).toBe("lg:col-span-6");
    expect(spans.get("maintenance")).toBe("lg:col-span-2");
    expect(spans.get("activity")).toBe("lg:col-span-6");
    const split = gridSpans(["maintenance", "metrics", "expiries", "driving"]);
    expect(split.get("maintenance")).toBe("lg:col-span-6");
    expect(split.get("expiries")).toBe("lg:col-span-3");
  });
});
