import { Car, Copy } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { vehicleName } from "@/features/garage/constants";
import { useVehicles } from "@/features/garage/hooks/use-vehicles";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatRegistration } from "@/utils/format";

/** No `vehicle` in the links: each form opens for whichever vehicle is active then. */
const ACTIVE = "active";

const GROUPS: { title: string; links: { label: string; path: string; category?: string }[] }[] = [
  {
    title: "New records",
    links: [
      { label: "Log fuel", path: "/fuel/new" },
      { label: "Log expense", path: "/expenses/new" },
      { label: "Log trip", path: "/trips/new" },
      { label: "Log service", path: "/maintenance/records/new" },
    ],
  },
  {
    title: "Expense shortcuts",
    // Aliases the expense form reads (features/expenses/link-category.ts).
    links: [
      { label: "Log parking", path: "/expenses/new", category: "parking" },
      { label: "Log toll", path: "/expenses/new", category: "toll" },
      { label: "Log maintenance", path: "/expenses/new", category: "maintenance" },
      { label: "Log insurance", path: "/expenses/new", category: "insurance" },
    ],
  },
];

/** A form's address on this site: no token or session, only the form, category and vehicle. */
const linkFor = (path: string, category: string | undefined, vehicleId: string) => {
  const url = new URL(path, location.origin);
  if (category) url.searchParams.set("category", category);
  if (vehicleId !== ACTIVE) url.searchParams.set("vehicle", vehicleId);
  return url.href;
};

const copy = async (link: string) => {
  try {
    await navigator.clipboard.writeText(link);
    toast.success("Link copied.");
  } catch {
    toast.error("Couldn't copy. Select the link and copy it instead.");
  }
};

/**
 * Quick-add links (Stitch "Settings — Quick-add Links"): links that open a new-record form, for
 * Siri Shortcuts or a Home Screen icon. One vehicle at a time, so the card stays short.
 * Deviations: the shell's Select and Accordion for the native select and details; one more line
 * in the Siri notes saying these are web links, not an iPhone app action.
 */
export function QuickAddCard() {
  const vehicles = useVehicles();
  const isMobile = useIsMobile();
  const [vehicleId, setVehicleId] = useState(ACTIVE);
  const list = vehicles.data ?? [];
  // A vehicle archived meanwhile drops back to the active one.
  const selected = list.some((vehicle) => vehicle.id === vehicleId) ? vehicleId : ACTIVE;

  return (
    <Card id="quick-add">
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1.5">
          <CardTitle role="heading" aria-level={2}>
            Quick-add links
          </CardTitle>
          <CardDescription>
            Create shortcuts that open AutoMate directly on a new record form
          </CardDescription>
        </div>
        {list.length > 0 && (
          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-80">
            <Label htmlFor="quick-add-vehicle">Vehicle</Label>
            <Select value={selected} onValueChange={setVehicleId}>
              <SelectTrigger id="quick-add-vehicle" className="w-full data-[size=default]:h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ACTIVE}>Active vehicle (no vehicle in the link)</SelectItem>
                {list.map((vehicle) => (
                  <SelectItem key={vehicle.id} value={vehicle.id}>
                    {vehicle.registrationNumber
                      ? `${vehicleName(vehicle)} · ${formatRegistration(vehicle.registrationNumber)}`
                      : vehicleName(vehicle)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {vehicles.isPending ? (
          <Skeleton className="h-48 rounded-lg" />
        ) : vehicles.isError && !vehicles.data ? (
          <ErrorState
            title="Couldn't load your vehicles"
            error={vehicles.error}
            onRetry={() => void vehicles.refetch()}
          />
        ) : list.length === 0 ? (
          <EmptyState
            icon={Car}
            title="Add a vehicle first"
            description="Quick-add links open a form for one of your vehicles."
            action={
              <Button asChild>
                <Link to="/garage/new">Add vehicle</Link>
              </Button>
            }
          />
        ) : (
          GROUPS.map((group) => (
            <section key={group.title} className="flex flex-col gap-2">
              <h3 className="text-xs text-muted-foreground">{group.title}</h3>
              <ul className="divide-y rounded-lg border bg-elevated">
                {group.links.map(({ label, path, category }) => {
                  const link = linkFor(path, category, selected);
                  return (
                    <li
                      key={label}
                      className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:gap-4"
                    >
                      <span className="text-sm sm:w-36 sm:shrink-0">{label}</span>
                      <div className="flex min-w-0 flex-1 gap-2">
                        <Input
                          readOnly
                          value={link}
                          aria-label={`${label} link`}
                          className="h-10 min-w-0 flex-1 font-mono text-xs"
                          onFocus={(event) => event.currentTarget.select()}
                        />
                        <Button
                          variant="outline"
                          className="h-10 shrink-0"
                          aria-label={`Copy ${label.toLowerCase()} link`}
                          onClick={() => void copy(link)}
                        >
                          <Copy data-icon="inline-start" />
                          Copy
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {/* Open on phones, where it's needed; folded away on larger screens. */}
        {list.length > 0 && (
          <Accordion
            type="single"
            collapsible
            defaultValue={isMobile ? "siri" : undefined}
            className="rounded-lg border bg-elevated px-4"
          >
            <AccordionItem value="siri" className="border-none">
              <AccordionTrigger>Set up Siri Shortcuts</AccordionTrigger>
              <AccordionContent className="flex flex-col gap-3 border-t pt-3">
                <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
                  <li>Open the Shortcuts app.</li>
                  <li>Tap + to make a new shortcut.</li>
                  <li>Add the Open URLs action.</li>
                  <li>Paste a link from above.</li>
                  <li>Name it, for example “Log fuel”.</li>
                  <li>Say “Hey Siri, Log fuel”.</li>
                </ol>
                <p className="text-xs text-muted-foreground">
                  To put it on your Home Screen, choose Add to Home Screen from the shortcut&apos;s
                  menu. Back Tap and the Action button can run it too, on iPhones that have them.
                </p>
                <p className="text-xs text-muted-foreground">
                  These links open AutoMate in Safari, not the Home Screen app, so you may need to
                  log in there once; after logging in you land on the form. They work like any web
                  link, not as a built-in iPhone app action.
                </p>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
      </CardContent>
    </Card>
  );
}
