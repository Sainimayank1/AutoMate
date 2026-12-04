import { OBD_LIVE_PIDS, type ObdPid } from "@automate/shared";
import { cn } from "cn";
import { SlidersHorizontal } from "lucide-react";
import { useId, useState } from "react";

import { SearchInput } from "@/components/common/search-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { displayUnit, GAUGE_PIDS, readingView } from "../live-format";
import type { PidReading, SupportedPids } from "../obd/obd-client";
import { useLiveStore } from "../stores/live-store";

const TILE_PIDS = OBD_LIVE_PIDS.filter(({ pid }) => !GAUGE_PIDS.includes(pid));

/** Stitch "Diagnostics — Live data": the other sensors as read-out tiles, searchable. */
export function SensorsCard({
  supported,
  readings,
  now,
  selected,
  onSelect,
  className,
}: {
  supported: SupportedPids;
  readings: Partial<Record<number, PidReading>>;
  now: number;
  selected: number | null;
  onSelect: (pid: number) => void;
  className?: string;
}) {
  const hidden = useLiveStore((state) => state.hidden);
  const [query, setQuery] = useState("");
  const chosen = TILE_PIDS.filter(({ pid }) => !hidden.includes(pid));
  const shown = chosen.filter(({ name }) =>
    name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <Card className={className}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle role="heading" aria-level={2}>
          Sensors
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <SearchInput
            value={query}
            onValueChange={setQuery}
            placeholder="Search sensors"
            className="w-48 max-sm:flex-1"
          />
          <ChooseSensors supported={supported} />
        </div>
      </CardHeader>
      <CardContent>
        {shown.length > 0 ? (
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {shown.map((definition) => (
              <li key={definition.pid}>
                <SensorTile
                  definition={definition}
                  supported={supported.has(definition.pid)}
                  reading={readings[definition.pid]}
                  now={now}
                  selected={selected === definition.pid}
                  onSelect={() => onSelect(definition.pid)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {chosen.length === 0
              ? "No sensors chosen. Use “Choose sensors” to add some."
              : `No sensor matches “${query.trim()}”.`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function SensorTile({
  definition,
  supported,
  reading,
  now,
  selected,
  onSelect,
}: {
  definition: ObdPid;
  supported: boolean;
  reading: PidReading | undefined;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const view = readingView(definition, supported, reading, now);
  const unit = definition.unit === "s" ? "" : ` ${displayUnit(definition)}`;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex h-full w-full flex-col justify-between gap-2 rounded-lg border bg-muted/30 p-3.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50",
        selected && "border-foreground/30 bg-muted/60",
      )}
    >
      <span className="flex items-start justify-between gap-1.5">
        <span className="text-xs text-muted-foreground">{definition.name}</span>
        {view.stale && (
          <Badge variant="outline" className="shrink-0">
            Stale
          </Badge>
        )}
      </span>
      <span>
        <span
          className={cn(
            "block font-mono text-base tabular-nums",
            view.value === null && "text-muted-foreground",
          )}
        >
          {view.value === null ? "—" : `${view.value}${unit}`}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{view.note}</span>
      </span>
    </button>
  );
}

/** Which tiles to read: fewer sensors, faster updates. Kept on this device. */
function ChooseSensors({ supported }: { supported: SupportedPids }) {
  const hidden = useLiveStore((state) => state.hidden);
  const setHidden = useLiveStore((state) => state.setHidden);
  const id = useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <SlidersHorizontal data-icon="inline-start" />
          Choose sensors
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-2 text-sm font-medium">Sensors to read</legend>
          {TILE_PIDS.map(({ pid, name }) => (
            <div key={pid} className="flex items-center gap-2.5">
              <Checkbox
                id={`${id}-${pid}`}
                checked={!hidden.includes(pid)}
                onCheckedChange={(checked) =>
                  setHidden(checked ? hidden.filter((item) => item !== pid) : [...hidden, pid])
                }
              />
              <Label htmlFor={`${id}-${pid}`} className="font-normal">
                {name}
                {!supported.has(pid) && (
                  <span className="text-xs text-muted-foreground"> · not supported</span>
                )}
              </Label>
            </div>
          ))}
        </fieldset>
      </PopoverContent>
    </Popover>
  );
}
