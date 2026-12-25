import { Fuel } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Can } from "@/components/common/can";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** The module's tabs, each its own route. */
const TABS = [
  { value: "overview", label: "Overview", path: "/fuel" },
  { value: "stations", label: "Stations", path: "/fuel/stations" },
] as const;

export function AddFuelButton() {
  return (
    <Can to="fuel.create">
      <Button asChild>
        <Link to="/fuel/new">
          <Fuel data-icon="inline-start" />
          Add fuel
        </Link>
      </Button>
    </Can>
  );
}

/** Stitch "Fuel — Stations": one header and the module's tabs above every Fuel tab. */
export function FuelHeader({
  tab,
  description,
  actions,
}: {
  tab: (typeof TABS)[number]["value"];
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <>
      <PageHeader title="Fuel & mileage" description={description} actions={actions} />
      <Tabs value={tab}>
        <TabsList aria-label="Fuel sections">
          {TABS.map((item) => (
            <TabsTrigger key={item.value} value={item.value} asChild>
              <Link to={item.path}>{item.label}</Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </>
  );
}
