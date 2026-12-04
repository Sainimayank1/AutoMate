import { describe, expect, it } from "vitest";

import type { FaultCodeRepair } from "@/modules/maintenance/service-records.service";

import { codeHistory, compareScan, scanChanges, type TimelineScan } from "./diagnostic-history";

/** Scans a day apart; "P0301" is stored, "P0171?" pending; `complete: false` missed a list. */
const timeline = (...scans: (string[] | { codes: string[]; complete: false })[]): TimelineScan[] =>
  scans.map((scan, index) => {
    const codes = Array.isArray(scan) ? scan : scan.codes;
    return {
      id: `scan-${index}`,
      // 9:30 each morning, a day apart from 01/12/2026.
      scannedAt: new Date(Date.UTC(2026, 11, 1 + index, 9, 30)),
      day: `2026-12-0${1 + index}`,
      complete: Array.isArray(scan),
      codes: codes.map((code) => ({
        code: code.replace("?", ""),
        kind: code.endsWith("?") ? "PENDING" : "STORED",
      })),
    };
  });

const changes = (scans: TimelineScan[], index: number) =>
  compareScan(scans, index).codes.map(({ code, change }) => `${code} ${change}`);

describe("compareScan", () => {
  it("names new, still reported and no longer reported codes against the previous scan", () => {
    const scans = timeline(["P0301", "P0420"], ["P0301", "P0171?"]);
    expect(changes(scans, 1)).toEqual([
      "P0171 NEW",
      "P0301 STILL_REPORTED",
      "P0420 NO_LONGER_REPORTED",
    ]);
    expect(compareScan(scans, 1).previous).toEqual({
      id: "scan-0",
      scannedAt: "2026-12-01T09:30:00.000Z",
    });
    expect(compareScan(scans, 1).codes.find(({ code }) => code === "P0171")?.kinds).toEqual([
      "PENDING",
    ]);
  });

  it("has nothing to compare for the first scan", () => {
    const comparison = compareScan(timeline(["P0301"]), 0);
    expect(comparison.previous).toBeNull();
    expect(comparison.codes.map(({ change }) => change)).toEqual(["NEW"]);
  });

  it("never calls a code gone when this scan missed a list, and skips such a scan as the previous", () => {
    const scans = timeline(["P0420"], { codes: [], complete: false }, ["P0420"]);
    // Scan 1 couldn't read every list: P0420 isn't "no longer reported".
    expect(compareScan(scans, 1)).toMatchObject({ complete: false, codes: [] });
    // Scan 2 compares with scan 0, the last one that read everything.
    expect(compareScan(scans, 2).previous?.id).toBe("scan-0");
    expect(changes(scans, 2)).toEqual(["P0420 STILL_REPORTED"]);
  });

  it("counts how often and how many scans in a row a code was reported, and whether it came back", () => {
    const scans = timeline(["P0301"], [], ["P0301"], { codes: [], complete: false }, ["P0301"]);
    expect(compareScan(scans, 4).codes[0]).toMatchObject({
      code: "P0301",
      timesSeen: 3,
      recurring: true,
      // Scan 3 missed a list: it neither breaks nor adds to the run.
      streak: 2,
    });
    expect(compareScan(scans, 0).codes[0]).toMatchObject({ recurring: false, streak: 1 });
  });

  it("summarises the changes for a list row", () => {
    const scans = timeline(["P0420"], ["P0301"], { codes: [], complete: false });
    expect(scanChanges(scans, 0)).toBeNull();
    expect(scanChanges(scans, 1)).toEqual({ new: 1, noLongerReported: 1 });
    expect(scanChanges(scans, 2)).toBeNull();
  });
});

describe("codeHistory", () => {
  it("lists every code once, those in the latest scan first", () => {
    const scans = timeline(["P0420", "P0301"], ["P0301"], ["P0301", "P0171?"]);
    expect(codeHistory(scans)).toEqual([
      {
        code: "P0171",
        kinds: ["PENDING"],
        firstSeenAt: "2026-12-03T09:30:00.000Z",
        lastSeenAt: "2026-12-03T09:30:00.000Z",
        inLatestScan: true,
        timesSeen: 1,
        recurring: false,
        streak: 1,
        repair: null,
      },
      {
        code: "P0301",
        kinds: ["STORED"],
        firstSeenAt: "2026-12-01T09:30:00.000Z",
        lastSeenAt: "2026-12-03T09:30:00.000Z",
        inLatestScan: true,
        timesSeen: 3,
        recurring: false,
        streak: 3,
        repair: null,
      },
      {
        code: "P0420",
        kinds: ["STORED"],
        firstSeenAt: "2026-12-01T09:30:00.000Z",
        lastSeenAt: "2026-12-01T09:30:00.000Z",
        inLatestScan: false,
        timesSeen: 1,
        recurring: false,
        streak: 0,
        repair: null,
      },
    ]);
    expect(codeHistory([])).toEqual([]);
  });
});

/** A repair for `codes` on `serviceDate`, saved at `savedAt` (UTC). */
const repair = (codes: string[], serviceDate: string, savedAt: string): FaultCodeRepair => ({
  recordId: `record-${serviceDate}`,
  title: "Coil replaced",
  serviceDate,
  createdAt: new Date(savedAt),
  codes,
});

describe("repairs", () => {
  // Scans on 01, 02 and 03/12 at 9:30; the coil was replaced on 02/12, logged at 9:00.
  const coil = repair(["P0301"], "2026-12-02", "2026-12-02T09:00:00Z");

  it("names the repair logged between the previous scan and this one", () => {
    const scans = timeline(["P0301"], [], ["P0301"]);
    expect(compareScan(scans, 1, [coil]).codes[0]).toMatchObject({
      code: "P0301",
      change: "NO_LONGER_REPORTED",
      repair: { recordId: "record-2026-12-02", title: "Coil replaced", serviceDate: "2026-12-02" },
    });
    // Scan 2 compares with scan 1, which came after the repair: none in between.
    expect(compareScan(scans, 2, [coil]).codes[0]?.repair).toBeNull();
    // The first scan has no previous one to bracket a repair with.
    expect(compareScan(scans, 0, [coil]).codes[0]?.repair).toBeNull();
  });

  it("counts a same-day scan only when it was read after the record was saved", () => {
    const scans = timeline(["P0301"], ["P0301"]);
    // Logged at 10:00 on 02/12: the 9:30 scan that day came before it.
    const later = repair(["P0301"], "2026-12-02", "2026-12-02T10:00:00Z");
    expect(codeHistory(scans, [later])[0]?.repair).toMatchObject({
      scansSince: 0,
      reportedSince: false,
    });
    expect(codeHistory(scans, [coil])[0]?.repair).toMatchObject({
      scansSince: 1,
      reportedSince: true,
    });
  });

  it("says how the scans after the latest repair went, never that it's fixed", () => {
    const quiet = timeline(["P0301"], [], { codes: [], complete: false }, []);
    expect(codeHistory(quiet, [coil])[0]?.repair).toEqual({
      recordId: "record-2026-12-02",
      title: "Coil replaced",
      serviceDate: "2026-12-02",
      // Scan 2 missed a list, so it can't vouch for P0301: scans 1 and 3 count.
      scansSince: 2,
      reportedSince: false,
    });
    const back = timeline(["P0301"], [], ["P0301"]);
    expect(codeHistory(back, [coil])[0]?.repair).toMatchObject({
      scansSince: 2,
      reportedSince: true,
    });
    // Only codes the record was linked to.
    expect(codeHistory(timeline(["P0420"]), [coil])[0]?.repair).toBeNull();
  });
});
