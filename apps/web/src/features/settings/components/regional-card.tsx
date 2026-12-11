import {
  createRegionalFormatter,
  DATE_PATTERN,
  DateFormat,
  DEFAULT_REGIONAL,
  DistanceUnit,
  EfficiencyUnit,
  isTimeZone,
  type RegionalPreferences,
  SUPPORTED_CURRENCIES,
  SUPPORTED_LOCALES,
  VolumeUnit,
} from "@automate/shared";
import { ChevronsUpDown } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { usePreferences, useUpdatePreferences } from "@/features/settings/hooks/use-settings";

type Key = keyof RegionalPreferences;

const languageName = new Intl.DisplayNames(["en"], {
  type: "language",
  languageDisplay: "standard",
});
const currencyName = new Intl.DisplayNames(["en"], { type: "currency" });

const FIELDS: {
  key: Exclude<Key, "timeZone">;
  label: string;
  hint?: string;
  options: { value: string; label: string }[];
}[] = [
  {
    key: "locale",
    label: "Number format",
    hint: "How digits are grouped and separated. The app stays in English.",
    options: SUPPORTED_LOCALES.map((locale) => ({
      value: locale,
      label: languageName.of(locale) ?? locale,
    })),
  },
  {
    key: "currency",
    label: "Currency",
    hint: "What every amount is in. Changing it relabels amounts; nothing is converted.",
    options: SUPPORTED_CURRENCIES.map((code) => ({
      value: code,
      label: `${code} — ${currencyName.of(code) ?? code}`,
    })),
  },
  {
    key: "distanceUnit",
    label: "Distance",
    options: [
      { value: DistanceUnit.KM, label: "Kilometres" },
      { value: DistanceUnit.MI, label: "Miles" },
    ],
  },
  {
    key: "volumeUnit",
    label: "Fuel volume",
    hint: "CNG stays in kg and electric in kWh",
    options: [
      { value: VolumeUnit.L, label: "Litres" },
      { value: VolumeUnit.US_GAL, label: "US gallons" },
      { value: VolumeUnit.IMP_GAL, label: "Imperial gallons" },
    ],
  },
  {
    key: "efficiencyUnit",
    label: "Fuel economy",
    options: [
      { value: EfficiencyUnit.KM_PER_L, label: "km/L" },
      { value: EfficiencyUnit.MPG_US, label: "MPG (US)" },
      { value: EfficiencyUnit.MPG_UK, label: "MPG (UK)" },
      { value: EfficiencyUnit.L_PER_100KM, label: "L/100 km" },
    ],
  },
  {
    key: "dateFormat",
    label: "Date format",
    options: Object.values(DateFormat).map((format) => ({
      value: format,
      label: DATE_PATTERN[format],
    })),
  },
];

/** "GMT+5:30": a zone's offset now (abbreviations such as IST are ambiguous outside a few zones). */
const zoneOffset = (timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" })
    .formatToParts(new Date())
    .find((part) => part.type === "timeZoneName")?.value ?? "";

/** ICU still lists some zones by their old names ("Asia/Calcutta"): offer the current ones. */
const RENAMED: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
};
const currentName = (zone: string) => {
  const renamed = RENAMED[zone];
  return renamed && isTimeZone(renamed) ? renamed : zone;
};

let knownZones: string[] | undefined;
/** Every zone the browser knows that the API takes, plus the chosen one if the browser spells it differently. */
function zonesWith(current: string) {
  knownZones ??= [...new Set(Intl.supportedValuesOf("timeZone").map(currentName))]
    .filter(isTimeZone)
    .sort();
  return knownZones.includes(current) ? knownZones : [current, ...knownZones];
}

function TimeZonePicker({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id="regional-timeZone"
          aria-describedby="regional-timeZone-hint"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="h-10 w-full justify-between font-normal"
        >
          <span className="truncate">
            {value} <span className="text-muted-foreground">{zoneOffset(value)}</span>
          </span>
          <ChevronsUpDown data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        {open && (
          <ZoneList
            value={value}
            onPick={(zone) => {
              onChange(zone);
              setOpen(false);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

function ZoneList({ value, onPick }: { value: string; onPick: (zone: string) => void }) {
  const zones = useMemo(
    () => zonesWith(value).map((zone) => ({ zone, offset: zoneOffset(zone) })),
    [value],
  );
  return (
    <Command>
      <CommandInput placeholder="Search time zones" aria-label="Search time zones" />
      <CommandList>
        <CommandEmpty>No time zone matches.</CommandEmpty>
        {zones.map(({ zone, offset }) => (
          <CommandItem
            key={zone}
            value={zone}
            keywords={[zone.replaceAll("_", " "), offset]}
            data-checked={zone === value}
            onSelect={() => onPick(zone)}
          >
            {zone}
            <span className="text-xs text-muted-foreground">{offset}</span>
          </CommandItem>
        ))}
      </CommandList>
    </Command>
  );
}

const SAMPLE_AT = new Date("2026-11-27T04:00:00Z"); // 9:30 AM in India

function Preview({ regional }: { regional: RegionalPreferences }) {
  const format = useMemo(() => createRegionalFormatter(regional), [regional]);
  const samples = [
    ["Amount", format.currency("125000")],
    ["Distance", format.distance(12500)],
    ["Economy", format.efficiency("16.8", "L")],
    ["Date and time", format.dateTime(SAMPLE_AT)],
  ];
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-elevated p-4">
      <h3 className="text-sm font-medium">Preview</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-4">
        {samples.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-mono text-sm tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * Stitch "Settings — Regional": how the account shows money, distances, fuel and dates, edited as
 * a draft with a live preview and saved together. A new currency is confirmed first: amounts keep
 * their numbers. Deviations: the confirmation is the app's alert dialog on phones too (stacked
 * buttons), not a bottom sheet; the time zone shows its GMT offset, not an abbreviation; names are
 * in English (the app's language) and there's no "More languages later" line (no date for it).
 */
export function RegionalCard() {
  const saved = usePreferences().data!.regional;
  const update = useUpdatePreferences();
  const [draft, setDraft] = useState(saved);
  const [confirming, setConfirming] = useState(false);
  const dirty = (Object.keys(draft) as Key[]).some((key) => draft[key] !== saved[key]);
  const set = (key: Key, value: string) => setDraft({ ...draft, [key]: value });

  const submit = () =>
    update.mutateAsync({ regional: draft }).then((result) => {
      // Null: kept on this device, which said so; the draft is what's shown as saved.
      if (!result) return;
      setDraft(result.regional);
      toast.success("Regional format saved.");
    });
  // A failed save is reported by the app's mutation toast; the draft stays to retry.
  const save = () =>
    draft.currency === saved.currency ? void submit().catch(() => {}) : setConfirming(true);
  const sample = (regional: RegionalPreferences) =>
    createRegionalFormatter(regional).currency("10000");

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Regional format
        </CardTitle>
        <CardDescription>
          How money, distances, fuel and dates are shown. Stored values never change.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          {FIELDS.map((field) => (
            <div key={field.key} className="flex flex-col gap-2">
              <Label htmlFor={`regional-${field.key}`}>{field.label}</Label>
              <Select value={draft[field.key]} onValueChange={(value) => set(field.key, value)}>
                <SelectTrigger
                  id={`regional-${field.key}`}
                  aria-describedby={field.hint ? `regional-${field.key}-hint` : undefined}
                  className="w-full data-[size=default]:h-10"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {field.options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {field.hint && (
                <p id={`regional-${field.key}-hint`} className="text-xs text-muted-foreground">
                  {field.hint}
                </p>
              )}
            </div>
          ))}
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Label htmlFor="regional-timeZone">Time zone</Label>
            <TimeZonePicker value={draft.timeZone} onChange={(zone) => set("timeZone", zone)} />
            <p id="regional-timeZone-hint" className="text-xs text-muted-foreground">
              Decides when “today” starts, quiet hours and when the daily email arrives.
            </p>
          </div>
          <div id="regional-language" className="flex flex-col gap-1 sm:col-span-2">
            <p className="text-sm font-medium">Language</p>
            <p className="text-sm text-muted-foreground">English</p>
          </div>
        </div>
        <Preview regional={draft} />
        <div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button
            variant="ghost"
            className="w-full sm:w-auto"
            onClick={() => setDraft(DEFAULT_REGIONAL)}
          >
            Reset to India defaults
          </Button>
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <Button
              className="w-full sm:w-auto"
              disabled={!dirty || update.isPending}
              onClick={save}
            >
              {update.isPending && <Spinner data-icon="inline-start" />}
              Save changes
            </Button>
            {!dirty && (
              <p className="text-center text-xs text-muted-foreground sm:order-first">No changes</p>
            )}
          </div>
        </div>
      </CardContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Change currency to ${draft.currency}?`}
        description={`Amounts you've already recorded keep their numbers: ${sample(saved)} becomes ${sample(draft)}. AutoMate doesn't convert currencies.`}
        confirmLabel="Change currency"
        onConfirm={submit}
      />
    </Card>
  );
}
