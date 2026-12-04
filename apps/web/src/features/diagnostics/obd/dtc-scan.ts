import {
  decodeDtc,
  decodeDtcReply,
  decodeFreezeFramePid,
  decodeMonitorStatus,
  DTC_SERVICES,
  type DtcKind,
  type MonitorStatus,
  OBD_LIVE_PIDS,
  OBD_SCAN_PIDS,
  pidHex,
} from "@automate/shared";

import { type EcuMessage, type ObdReply, parseObdReply, type Protocol } from "./elm-parse";
import type { Elm327 } from "./elm327";
import { ObdError } from "./errors";
import { byEnginePreference, type PidReading, readPid, type SupportedPids } from "./obd-client";

export type ScanStep = "STATUS" | "STORED" | "PENDING" | "PERMANENT" | "FREEZE_FRAME" | "COUNTERS";

export const SCAN_STEPS: readonly ScanStep[] = [
  "STATUS",
  "STORED",
  "PENDING",
  "PERMANENT",
  "FREEZE_FRAME",
  "COUNTERS",
];

export type StepOutcome =
  | { state: "waiting" | "running" | "done" }
  /** Not in the car's supported list, or the car declined the request. */
  | { state: "unsupported" }
  | { state: "failed"; problem: "NO_ANSWER" | "UNREADABLE" };

export type ScanCode = { code: string; kind: DtcKind; ecu: string };
export type EcuStatus = MonitorStatus & { ecu: string };
export type FreezeFrame = { code: string; ecu: string; values: { pid: number; value: number }[] };

/** What one scan read: only what the car answered, step by step. Memory only (saved in phase 4). */
export type DtcScan = {
  steps: Record<ScanStep, StepOutcome>;
  /** The engine's first. */
  statuses: EcuStatus[];
  codes: ScanCode[];
  freezeFrame: FreezeFrame | null;
  counters: Partial<Record<number, PidReading>>;
  startedAt: number;
  finishedAt: number | null;
};

/** On if any ECU says so; null when no ECU answered 01 01. */
export const milOn = (scan: DtcScan) =>
  scan.statuses.length > 0 ? scan.statuses.some((status) => status.milOn) : null;

type Context = {
  elm: Elm327;
  protocol: Protocol;
  supported: SupportedPids;
  update: (patch: Partial<DtcScan>) => void;
  scan: () => DtcScan;
};

const DONE: StepOutcome = { state: "done" };
const UNSUPPORTED: StepOutcome = { state: "unsupported" };

const sorted = (messages: EcuMessage[]) =>
  [...messages].sort((x, y) => byEnginePreference(x.ecu, y.ecu));

/** An ELM failure, or a reply nobody could read; a 7F negative answer means "not supported". */
function unanswered(reply: ObdReply, service: number): StepOutcome {
  if (!reply.ok) {
    const silent = reply.failure === "NO_DATA" || reply.failure === "NO_VEHICLE";
    return { state: "failed", problem: silent ? "NO_ANSWER" : "UNREADABLE" };
  }
  return reply.messages.some(({ bytes }) => bytes[0] === 0x7f && bytes[1] === service)
    ? UNSUPPORTED
    : { state: "failed", problem: "UNREADABLE" };
}

async function readStatus({ elm, protocol, supported, update }: Context): Promise<StepOutcome> {
  if (!supported.has(0x01)) return UNSUPPORTED;
  const reply = parseObdReply(await elm.send("0101"), protocol);
  const statuses = reply.ok
    ? sorted(reply.messages).flatMap(({ ecu, bytes }) => {
        const status = decodeMonitorStatus(bytes);
        return status ? [{ ecu, ...status }] : [];
      })
    : [];
  if (statuses.length === 0) return unanswered(reply, 0x01);
  update({ statuses });
  return DONE;
}

async function readCodes(kind: DtcKind, { elm, protocol, update, scan }: Context) {
  const { request } = DTC_SERVICES[kind];
  const reply = parseObdReply(await elm.send(request), protocol);
  // NO DATA: no ECU had a code of this kind to report.
  if (!reply.ok && reply.failure === "NO_DATA") return DONE;
  const can = protocol.family !== "LEGACY";
  const answers = reply.ok
    ? sorted(reply.messages).flatMap(({ ecu, bytes }) => {
        const codes = decodeDtcReply(bytes, kind, can);
        return codes ? [{ ecu, codes }] : [];
      })
    : [];
  if (answers.length === 0) return unanswered(reply, parseInt(request, 16));
  const found: ScanCode[] = [];
  for (const { ecu, codes } of answers) {
    for (const code of codes) {
      // The older protocols spread one ECU's codes over several messages.
      if (!found.some((item) => item.code === code && item.ecu === ecu)) {
        found.push({ code, kind, ecu });
      }
    }
  }
  update({ codes: [...scan().codes, ...found] });
  return DONE;
}

/** Frame 0: the code that stored it (02 02 00), then the values the car kept with it. */
async function readFreezeFrame({ elm, protocol, supported, update }: Context) {
  const reply = parseObdReply(await elm.send("020200"), protocol);
  if (!reply.ok && reply.failure === "NO_DATA") return DONE;
  const answers = reply.ok
    ? sorted(reply.messages).filter(
        ({ bytes }) =>
          bytes[0] === 0x42 && bytes[1] === 0x02 && bytes[2] === 0 && bytes.length >= 5,
      )
    : [];
  if (answers.length === 0) return unanswered(reply, 0x02);
  // 00 00: no freeze frame stored, and the rest of service 02 means nothing.
  const source = answers
    .map(({ ecu, bytes }) => ({ ecu, code: decodeDtc(bytes[3] ?? 0, bytes[4] ?? 0) }))
    .find(({ code }) => code !== null);
  if (!source?.code) return DONE;

  const values: FreezeFrame["values"] = [];
  for (const definition of OBD_LIVE_PIDS) {
    if (!supported.get(definition.pid)?.includes(source.ecu)) continue;
    const frame = parseObdReply(await elm.send(`02${pidHex(definition.pid)}00`), protocol);
    const message = frame.ok ? frame.messages.find(({ ecu }) => ecu === source.ecu) : undefined;
    const result = message && decodeFreezeFramePid(definition, message.bytes);
    if (result?.ok) values.push({ pid: definition.pid, value: result.value });
  }
  update({ freezeFrame: { code: source.code, ecu: source.ecu, values } });
  return DONE;
}

async function readCounters({ elm, protocol, supported, update }: Context) {
  const definitions = OBD_SCAN_PIDS.filter(({ pid }) => supported.has(pid));
  if (definitions.length === 0) return UNSUPPORTED;
  const counters: DtcScan["counters"] = {};
  for (const definition of definitions) {
    counters[definition.pid] = await readPid(elm, protocol, definition);
  }
  update({ counters });
  return DONE;
}

const RUNNERS: Record<ScanStep, (context: Context) => Promise<StepOutcome>> = {
  STATUS: readStatus,
  STORED: (context) => readCodes("STORED", context),
  PENDING: (context) => readCodes("PENDING", context),
  PERMANENT: (context) => readCodes("PERMANENT", context),
  FREEZE_FRAME: readFreezeFrame,
  COUNTERS: readCounters,
};

/**
 * Reads the car's fault codes, one step at a time (read-only services 01, 03, 07, 0A, 02). A step
 * that fails doesn't stop the others; a lost session marks the rest failed. Never throws for the
 * car's or the adapter's answers.
 */
export async function runDtcScan({
  elm,
  protocol,
  supported,
  onUpdate,
}: {
  elm: Elm327;
  protocol: Protocol;
  supported: SupportedPids;
  onUpdate: (scan: DtcScan) => void;
}): Promise<DtcScan> {
  let scan: DtcScan = {
    steps: Object.fromEntries(SCAN_STEPS.map((step) => [step, { state: "waiting" }])) as Record<
      ScanStep,
      StepOutcome
    >,
    statuses: [],
    codes: [],
    freezeFrame: null,
    counters: {},
    startedAt: Date.now(),
    finishedAt: null,
  };
  const update = (patch: Partial<DtcScan>) => {
    scan = { ...scan, ...patch };
    onUpdate(scan);
  };
  const setStep = (step: ScanStep, outcome: StepOutcome) =>
    update({ steps: { ...scan.steps, [step]: outcome } });
  const context: Context = { elm, protocol, supported, update, scan: () => scan };

  for (const [index, step] of SCAN_STEPS.entries()) {
    setStep(step, { state: "running" });
    try {
      setStep(step, await RUNNERS[step](context));
    } catch (error) {
      if (!(error instanceof ObdError)) throw error;
      // The session ended (link lost, adapter silent): nothing more can be read.
      for (const rest of SCAN_STEPS.slice(index)) {
        setStep(rest, { state: "failed", problem: "NO_ANSWER" });
      }
      break;
    }
  }
  update({ finishedAt: Date.now() });
  return scan;
}
