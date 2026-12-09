import {
  captureGapMinutes,
  FUEL_UNIT,
  type FuelLocation,
  type FuelStationLinkValues,
  LOCATION_LATE_MINUTES,
  STATION_SEARCH_RADIUS_M,
  type StationCandidate,
  type StationConfidence,
  stationNameSchema,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Search, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { FormField } from "@/components/common/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useSetFuelStation, useStationCandidates } from "@/features/fuel/hooks/use-fuel";
import { useIsMobile } from "@/hooks/use-mobile";
import { distanceLabel, formatCurrency, formatDateTime, formatVolume } from "@/utils/format";

const CONFIDENCE: Record<StationConfidence, { label: string; className: string }> = {
  LIKELY: { label: "Likely match", className: "bg-primary/15 text-primary" },
  POSSIBLE: { label: "Possible", className: "bg-muted text-muted-foreground" },
  FAR: { label: "Far", className: "bg-muted text-muted-foreground" },
};

/** "40 m", or yards for an account in miles. */
const nearby = (metres: number) =>
  distanceLabel() === "mi" ? `${Math.round(metres * 1.0936)} yd` : `${metres} m`;

/** "35 min", "3 h", "2 days". */
const gapText = (minutes: number) =>
  minutes < 60
    ? `${minutes} min`
    : minutes < 48 * 60
      ? `${Math.round(minutes / 60)} h`
      : `${Math.round(minutes / 1440)} days`;

/**
 * Stitch "Fuel — Identify station — Mobile / Desktop": the user picks the pump a fill-up was
 * bought at. Their own stations nearby come first (no provider call); OpenStreetMap is searched
 * only when they tap; a typed name always works. Nothing is linked until they choose.
 */
/** What the sheet reads from a fill-up: a map point or a row of a station's page. */
export type IdentifiableFill = Pick<
  FuelLocation,
  | "id"
  | "vehicleId"
  | "filledAt"
  | "fuelType"
  | "quantity"
  | "totalAmount"
  | "locationCapturedAt"
  | "stationId"
>;

export function IdentifyStation({
  fill,
  open,
  onOpenChange,
}: {
  fill: IdentifiableFill;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const mobile = useIsMobile();
  const summary = `Fill-up on ${formatDateTime(fill.filledAt)} · ${formatVolume(fill.quantity, FUEL_UNIT[fill.fuelType])} · ${formatCurrency(fill.totalAmount)}`;
  const body = open && <Choices fill={fill} onDone={() => onOpenChange(false)} />;

  return mobile ? (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[92svh] gap-0 overflow-y-auto rounded-t-xl">
        <SheetHeader className="pr-12">
          <SheetTitle>Identify the station</SheetTitle>
          <SheetDescription className="tabular-nums">{summary}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-5">{body}</div>
      </SheetContent>
    </Sheet>
  ) : (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Identify the station</DialogTitle>
          <DialogDescription className="tabular-nums">{summary}</DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}

function Choices({ fill, onDone }: { fill: IdentifiableFill; onDone: () => void }) {
  const [searchOsm, setSearchOsm] = useState(false);
  const yours = useStationCandidates(fill, false, true);
  const searched = useStationCandidates(fill, true, searchOsm);
  const shown = (searchOsm && searched.data) || yours.data;
  const setStation = useSetFuelStation();
  const choose = (link: FuelStationLinkValues | null) =>
    setStation.mutate({ fill, link }, { onSuccess: onDone });

  const gap = captureGapMinutes(fill.filledAt, fill.locationCapturedAt);
  const late = gap !== null && gap > LOCATION_LATE_MINUTES;
  const after = fill.locationCapturedAt !== null && fill.locationCapturedAt > fill.filledAt;

  return (
    <div className="flex flex-col gap-4 text-sm">
      <p className="text-muted-foreground">Nothing is linked until you choose a station.</p>
      {late && (
        <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          Location recorded {gapText(gap)} {after ? "after" : "before"} this fill-up. It may not be
          where you filled up.
        </p>
      )}

      <section aria-labelledby="near-fill-up" className="flex flex-col gap-2">
        <h3 id="near-fill-up" className="text-xs font-medium text-muted-foreground">
          Near this fill-up
        </h3>
        {yours.isPending ? (
          <div className="flex flex-col gap-2" aria-label="Loading stations">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : yours.isError ? (
          <p className="text-destructive">
            Couldn't load your stations.{" "}
            <Button variant="link" className="h-auto p-0" onClick={() => void yours.refetch()}>
              Try again
            </Button>
          </p>
        ) : shown?.candidates.length ? (
          <ul className="divide-y rounded-lg border">
            {shown.candidates.map((candidate) => (
              <li key={candidate.stationId ?? candidate.sourceId}>
                <CandidateRow
                  candidate={candidate}
                  linked={candidate.stationId !== null && candidate.stationId === fill.stationId}
                  disabled={setStation.isPending}
                  onChoose={() => choose(linkOf(candidate))}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            {searchOsm && searched.data
              ? `No fuel stations found within ${nearby(STATION_SEARCH_RADIUS_M)} on OpenStreetMap.`
              : "None of your stations are near this fill-up."}
          </p>
        )}
      </section>

      {!searched.data && (
        <div className="flex flex-col gap-1.5">
          <Button
            variant="outline"
            disabled={searched.isFetching}
            onClick={() => (searched.isError ? void searched.refetch() : setSearchOsm(true))}
          >
            {searched.isFetching ? <Spinner /> : <Search aria-hidden />}
            Search OpenStreetMap
          </Button>
          {searched.isError ? (
            <p className="text-destructive" role="alert">
              Couldn't search OpenStreetMap right now. Pick one of your stations or enter the name.
            </p>
          ) : (
            <p className="text-muted-foreground">
              Sends this fill-up's location to OpenStreetMap to find fuel stations within{" "}
              {nearby(STATION_SEARCH_RADIUS_M)}.
            </p>
          )}
        </div>
      )}
      {searchOsm && (
        <p className="text-xs text-muted-foreground">Station data © OpenStreetMap contributors</p>
      )}

      <NameForm disabled={setStation.isPending} onSave={(name) => choose({ name })} />

      {fill.stationId && (
        <Button
          variant="ghost"
          className="self-center text-destructive hover:text-destructive"
          disabled={setStation.isPending}
          onClick={() => choose(null)}
        >
          Remove station from this fill-up
        </Button>
      )}
    </div>
  );
}

const linkOf = (candidate: StationCandidate): FuelStationLinkValues =>
  candidate.stationId
    ? { stationId: candidate.stationId }
    : {
        openStreetMap: {
          sourceId: candidate.sourceId!,
          name: candidate.name,
          address: candidate.address,
          latitude: candidate.latitude,
          longitude: candidate.longitude,
        },
      };

function CandidateRow({
  candidate,
  linked,
  disabled,
  onChoose,
}: {
  candidate: StationCandidate;
  linked: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  const confidence = CONFIDENCE[candidate.confidence];
  return (
    <button
      type="button"
      disabled={disabled || linked}
      onClick={onChoose}
      className="flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent"
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate font-medium">{candidate.name}</span>
        {candidate.address && (
          <span className="truncate text-xs text-muted-foreground">{candidate.address}</span>
        )}
        <span className="flex flex-wrap gap-1.5 pt-0.5">
          <Badge className={confidence.className}>{confidence.label}</Badge>
          {candidate.stationId && <Badge variant="secondary">Your station</Badge>}
          {linked && <Badge variant="outline">Linked</Badge>}
        </span>
      </span>
      <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
        {nearby(candidate.distanceM)}
      </span>
    </button>
  );
}

/** "Not listed?": a station by name, placed where the fill-up was logged. */
function NameForm({ disabled, onSave }: { disabled: boolean; onSave: (name: string) => void }) {
  const form = useForm({ resolver: zodResolver(stationNameSchema), defaultValues: { name: "" } });
  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(({ name }) => onSave(name))}
      className="flex flex-col gap-2 border-t pt-4"
    >
      <FormField
        control={form.control}
        name="name"
        label="Not listed?"
        render={(field) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              {...field}
              autoComplete="off"
              placeholder="Station name, e.g. HP Sector 14"
              className="h-10"
            />
            <Button type="submit" className="h-10" disabled={disabled}>
              Save station
            </Button>
          </div>
        )}
      />
    </form>
  );
}
