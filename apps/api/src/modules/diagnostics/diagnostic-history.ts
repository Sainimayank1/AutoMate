import type {
  DiagnosticCodeComparison,
  DiagnosticCodeHistory,
  DiagnosticRepair,
  DiagnosticScanDetail,
  DtcKind,
} from "@automate/shared";

import type { FaultCodeRepair } from "@/modules/maintenance/service-records.service";

/** One saved scan as the history needs it, oldest first. */
export type TimelineScan = {
  id: string;
  scannedAt: Date;
  /** The day it was read on, in the account's time zone (YYYY-MM-DD). */
  day: string;
  /** Every code list was read: only then does a missing code count as missing. */
  complete: boolean;
  codes: { code: string; kind: DtcKind }[];
};

const KIND_ORDER: DtcKind[] = ["STORED", "PENDING", "PERMANENT"];
const CHANGE_ORDER = { NEW: 0, STILL_REPORTED: 1, NO_LONGER_REPORTED: 2 } as const;

const kindsOf = (scan: TimelineScan, code: string) =>
  KIND_ORDER.filter((kind) => scan.codes.some((item) => item.code === code && item.kind === kind));
const reports = (scan: TimelineScan, code: string) => scan.codes.some((item) => item.code === code);

/** Read after the repair: on a later day, or the same day after the record was saved. */
const after = (scan: TimelineScan, repair: FaultCodeRepair) =>
  scan.day > repair.serviceDate ||
  (scan.day === repair.serviceDate && scan.scannedAt > repair.createdAt);
const asRepair = ({ recordId, title, serviceDate }: FaultCodeRepair): DiagnosticRepair => ({
  recordId,
  title,
  serviceDate,
});

/**
 * A code's record up to `upTo` (an index in the timeline). A scan that missed a code list neither
 * breaks a streak nor makes a gap: it can't say the code was gone.
 */
function codeRecord(timeline: TimelineScan[], code: string, upTo: number) {
  let timesSeen = 0;
  let gap = false;
  let recurring = false;
  for (const scan of timeline.slice(0, upTo + 1)) {
    if (reports(scan, code)) {
      if (gap) recurring = true;
      timesSeen += 1;
      gap = false;
    } else if (timesSeen > 0 && scan.complete) {
      gap = true;
    }
  }
  let streak = 0;
  for (let index = upTo; index >= 0; index -= 1) {
    const scan = timeline[index]!;
    if (reports(scan, code)) streak += 1;
    else if (scan.complete) break;
  }
  return { timesSeen, recurring, streak };
}

/**
 * The scan at `index` against the latest earlier scan that read every code list, with the repair
 * logged for each code between the two (`repairs` oldest first).
 */
export function compareScan(
  timeline: TimelineScan[],
  index: number,
  repairs: FaultCodeRepair[] = [],
): DiagnosticScanDetail["comparison"] {
  const scan = timeline[index]!;
  const previous = timeline.slice(0, index).findLast((item) => item.complete) ?? null;
  const current = [...new Set(scan.codes.map(({ code }) => code))];
  const repairOf = (code: string) => {
    const repair = previous
      ? repairs.findLast(
          (item) => item.codes.includes(code) && !after(previous, item) && after(scan, item),
        )
      : undefined;
    return repair ? asRepair(repair) : null;
  };
  const codes: DiagnosticCodeComparison[] = current.map((code) => ({
    code,
    // The first scan's codes are all new: seen for the first time.
    change: previous && reports(previous, code) ? "STILL_REPORTED" : "NEW",
    kinds: kindsOf(scan, code),
    ...codeRecord(timeline, code, index),
    repair: repairOf(code),
  }));
  if (previous && scan.complete) {
    for (const code of new Set(previous.codes.map((item) => item.code))) {
      if (current.includes(code)) continue;
      codes.push({
        code,
        change: "NO_LONGER_REPORTED",
        kinds: kindsOf(previous, code),
        ...codeRecord(timeline, code, index),
        repair: repairOf(code),
      });
    }
  }
  codes.sort(
    (a, b) => CHANGE_ORDER[a.change] - CHANGE_ORDER[b.change] || a.code.localeCompare(b.code),
  );
  return {
    previous: previous && { id: previous.id, scannedAt: previous.scannedAt.toISOString() },
    complete: scan.complete,
    codes,
  };
}

/** New and no-longer-reported counts for a list row; null when there's nothing to compare. */
export function scanChanges(timeline: TimelineScan[], index: number) {
  const scan = timeline[index];
  if (!scan?.complete || !timeline.slice(0, index).some((item) => item.complete)) return null;
  const { codes } = compareScan(timeline, index);
  return {
    new: codes.filter(({ change }) => change === "NEW").length,
    noLongerReported: codes.filter(({ change }) => change === "NO_LONGER_REPORTED").length,
  };
}

/**
 * Every code the timeline reported, those in the latest scan first, then the most recent; each
 * with its latest repair and what the scans after it said (`repairs` oldest first).
 */
export function codeHistory(
  timeline: TimelineScan[],
  repairs: FaultCodeRepair[] = [],
): DiagnosticCodeHistory[] {
  const repairOf = (code: string): DiagnosticCodeHistory["repair"] => {
    const repair = repairs.findLast((item) => item.codes.includes(code));
    if (!repair) return null;
    // A scan that missed a code list and didn't report it can't say anything about it.
    const since = timeline.filter(
      (scan) => after(scan, repair) && (scan.complete || reports(scan, code)),
    );
    return {
      ...asRepair(repair),
      scansSince: since.length,
      reportedSince: since.some((scan) => reports(scan, code)),
    };
  };
  const latest = timeline.length - 1;
  const codes = new Map<string, { first: TimelineScan; last: TimelineScan }>();
  for (const scan of timeline) {
    for (const { code } of scan.codes) {
      const seen = codes.get(code);
      codes.set(code, { first: seen?.first ?? scan, last: scan });
    }
  }
  return [...codes]
    .map(([code, { first, last }]) => ({
      code,
      kinds: kindsOf(last, code),
      firstSeenAt: first.scannedAt.toISOString(),
      lastSeenAt: last.scannedAt.toISOString(),
      inLatestScan: last === timeline[latest],
      ...codeRecord(timeline, code, latest),
      repair: repairOf(code),
    }))
    .sort(
      (a, b) =>
        Number(b.inLatestScan) - Number(a.inLatestScan) ||
        b.lastSeenAt.localeCompare(a.lastSeenAt) ||
        a.code.localeCompare(b.code),
    );
}
