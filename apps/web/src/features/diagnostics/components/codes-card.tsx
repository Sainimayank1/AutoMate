import { type DtcKind, dtcSystem, dtcUrgency } from "@automate/shared";
import { cn } from "cn";
import { CircleCheck, Eye, TriangleAlert, Wrench } from "lucide-react";

import { StatusBadge, type StatusTone } from "@/components/common/status-badge";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

import { useDtcLibrary } from "../hooks/use-dtc-library";
import { ecuLabel } from "../live-format";
import { type DtcScan, milOn, type ScanCode } from "../obd/dtc-scan";

const KINDS: { kind: DtcKind; label: string; note?: string }[] = [
  { kind: "STORED", label: "Stored" },
  { kind: "PENDING", label: "Pending" },
  {
    kind: "PERMANENT",
    label: "Permanent",
    note: "The car keeps these until its own checks pass again, even after a workshop clears codes.",
  },
];

const URGENCY_BADGE = {
  PROMPT: { tone: "warning", icon: TriangleAlert },
  SOON: { tone: "neutral", icon: Wrench },
  WATCH: { tone: "neutral", icon: Eye },
} as const satisfies Record<string, { tone: StatusTone; icon: unknown }>;

const LIKELIHOOD = { high: "Often", medium: "Sometimes", low: "Rarely" } as const;

/** Stitch "Diagnostics — Fault codes": the codes by how the car reported them. */
export function CodesCard({
  scan,
  scanning,
  className,
}: {
  scan: DtcScan;
  scanning: boolean;
  className?: string;
}) {
  const read = KINDS.some(({ kind }) => scan.steps[kind].state === "done");
  const empty = scanning
    ? "Codes appear here as they're read."
    : read
      ? "No codes reported in this scan"
      : "The car didn't report its codes in this scan.";

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Codes
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {scan.codes.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            {!scanning && read && (
              <CircleCheck aria-hidden className="size-5 text-muted-foreground" />
            )}
            <p
              className={cn("text-sm", scanning || !read ? "text-muted-foreground" : "font-medium")}
            >
              {empty}
            </p>
          </div>
        ) : (
          KINDS.map(({ kind, label, note }) => {
            const codes = scan.codes.filter((item) => item.kind === kind);
            if (codes.length === 0) return null;
            return (
              <section key={kind} aria-label={`${label} codes`} className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="text-sm font-medium">{label}</h3>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {codes.length}
                  </span>
                </div>
                {note && <p className="text-xs text-muted-foreground">{note}</p>}
                {codes.map((item) => (
                  <CodeItem key={`${item.ecu}-${item.code}`} item={item} scan={scan} />
                ))}
              </section>
            );
          })
        )}
      </CardContent>
      <CardFooter className="border-t text-xs text-muted-foreground">
        Descriptions: OBDex (CC0)
      </CardFooter>
    </Card>
  );
}

function CodeItem({ item, scan }: { item: ScanCode; scan: DtcScan }) {
  const library = useDtcLibrary();
  const { code, ecu } = item;
  const kinds = scan.codes.filter((other) => other.code === code).map(({ kind }) => kind);
  const urgency = dtcUrgency(code, kinds, milOn(scan));
  const badge = URGENCY_BADGE[urgency.level];
  const description = library.data?.describe(code);
  const title = description
    ? description.known
      ? description.title
      : description.manufacturer
        ? "Manufacturer-specific code. Its meaning depends on the car maker."
        : "Unknown code. No generic description."
    : library.isError
      ? "Description unavailable"
      : "Loading description…";
  const causes = description?.known ? description.causes : [];
  const manufacturer = description && !description.known && description.manufacturer;
  const frozen = scan.freezeFrame?.code === code && scan.freezeFrame.ecu === ecu;

  return (
    <article className="flex flex-col gap-2.5 rounded-lg border bg-muted/30 p-3.5">
      {/* Mobile: the code and the badge, the title below; wider: code, title, badge. */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <span className="font-mono text-base tabular-nums">{code}</span>
        <span
          className={cn(
            "order-last basis-full text-sm sm:order-none sm:basis-0 sm:flex-1",
            !description?.known && "text-muted-foreground",
          )}
        >
          {title}
        </span>
        <StatusBadge
          tone={badge.tone}
          icon={badge.icon}
          label={urgency.label}
          className="ml-auto"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {dtcSystem(code)}
        {manufacturer && " · Manufacturer-specific"} ·{" "}
        <span className="font-mono whitespace-nowrap">{ecuLabel(ecu)}</span>
      </p>
      <p className="text-xs text-muted-foreground">{urgency.reason}</p>
      {causes.length > 0 && (
        <Accordion type="single" collapsible>
          <AccordionItem value="causes" className="border-none">
            <AccordionTrigger className="py-1 text-xs">Possible causes</AccordionTrigger>
            <AccordionContent className="flex flex-col gap-2">
              <ul className="flex flex-col gap-1.5">
                {causes.map((cause) => (
                  <li
                    key={cause.text}
                    className="flex items-start justify-between gap-3 text-xs text-muted-foreground"
                  >
                    <span>{cause.text}</span>
                    <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 font-medium text-foreground">
                      {LIKELIHOOD[cause.likelihood]}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Common possibilities, not a diagnosis: a workshop confirms the cause.
              </p>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
      {frozen && (
        <div className="flex justify-end border-t pt-2">
          {/* A button, not a #hash link: route changes scroll the page to the top. */}
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs"
            onClick={() => document.getElementById("freeze-frame")?.scrollIntoView()}
          >
            Freeze frame
          </Button>
        </div>
      )}
    </article>
  );
}
