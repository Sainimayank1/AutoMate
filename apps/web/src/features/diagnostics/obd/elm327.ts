import {
  elmFailure,
  parseObdReply,
  parseProtocol,
  parseVoltage,
  type Protocol,
  replyLines,
} from "./elm-parse";
import { fromBrowserError, ObdError } from "./errors";
import { discoverSupportedPids, type SupportedPids } from "./obd-client";
import type { ObdTransport } from "./transport";

/**
 * The only ELM327 commands AutoMate sends: reset, output format, adaptive timing, automatic
 * protocol search and read-outs. Nothing that writes the adapter's settings beyond the session,
 * monitors the bus or sets custom headers.
 */
const AT_COMMANDS = new Set([
  "ATZ",
  "ATE0",
  "ATL0",
  "ATS0",
  "ATH1",
  "ATAT1",
  "ATSP0",
  "ATI",
  "ATRV",
  "ATDPN",
]);

/**
 * Read-only OBD-II requests: 01 current data (PID), 02 freeze frame (PID + frame), 03 / 07 / 0A
 * stored, pending and permanent codes, 09 vehicle information (PID). Service 04 (clear codes) and
 * everything else can't pass.
 */
const OBD_REQUEST = /^(?:01[0-9A-F]{2}|02[0-9A-F]{4}|03|07|0A|09[0-9A-F]{2})$/;

export function isAllowedCommand(command: string): boolean {
  return AT_COMMANDS.has(command) || OBD_REQUEST.test(command);
}

const DEFAULT_TIMEOUT_MS = 3_000;
/** The adapter's buffer is 512 bytes; anything far beyond that is not a reply. */
const MAX_REPLY_CHARS = 8_192;

type Pending = {
  command: string;
  resolve: (lines: string[]) => void;
  reject: (error: ObdError) => void;
  timer: ReturnType<typeof setTimeout>;
};

/**
 * One ELM327 session over a transport. Commands queue and only one is ever in flight: the next is
 * written only after the adapter's `>` prompt, because any byte sent mid-command aborts it.
 * A timeout or a dropped link ends the session (the adapter's state is unknown after it).
 */
export class Elm327 {
  /** Called once if the session ends on its own (link lost, adapter stopped answering). */
  onClose: ((error: ObdError) => void) | null = null;

  #transport: ObdTransport;
  #buffer = "";
  #pending: Pending | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  #ended: ObdError | null = null;

  constructor(transport: ObdTransport) {
    this.#transport = transport;
    transport.onData = (text) => this.#receive(text);
    transport.onClose = (error) =>
      this.#end(error ?? new ObdError("CONNECTION_LOST", "The adapter disconnected."));
  }

  /** Sends a command; resolves with its reply lines (echo and status noise removed). */
  send(command: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string[]> {
    const result = this.#queue.then(() => this.#run(command, timeoutMs));
    this.#queue = result.catch(() => undefined);
    return result;
  }

  /** Ends the session on purpose; a waiting command is rejected, `onClose` isn't called. */
  async close(): Promise<void> {
    this.onClose = null;
    this.#end(new ObdError("CONNECTION_LOST", "Disconnected."));
    await this.#transport.close().catch(() => undefined);
  }

  #run(command: string, timeoutMs: number): Promise<string[]> {
    if (this.#ended) return Promise.reject(this.#ended);
    if (!isAllowedCommand(command)) {
      return Promise.reject(
        new ObdError("COMMAND_BLOCKED", `${command} isn't a read-only diagnostic command.`),
      );
    }
    this.#buffer = "";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.#end(new ObdError("TIMEOUT", "The adapter stopped answering.")),
        timeoutMs,
      );
      this.#pending = { command, resolve, reject, timer };
      this.#transport
        .write(`${command}\r`)
        .catch((error: unknown) => this.#end(fromBrowserError(error, "CONNECTION_LOST")));
    });
  }

  #receive(text: string) {
    // Bytes between commands (a late banner, noise) belong to no command.
    if (!this.#pending) return;
    this.#buffer += text;
    const prompt = this.#buffer.indexOf(">");
    if (prompt === -1) {
      if (this.#buffer.length > MAX_REPLY_CHARS) {
        this.#end(new ObdError("ADAPTER_ERROR", "The adapter sent an endless reply."));
      }
      return;
    }
    const { command, resolve, timer } = this.#pending;
    const reply = this.#buffer.slice(0, prompt);
    this.#pending = null;
    this.#buffer = "";
    clearTimeout(timer);
    resolve(replyLines(reply, command));
  }

  #end(error: ObdError) {
    if (this.#ended) return;
    this.#ended = error;
    const pending = this.#pending;
    this.#pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    const onClose = this.onClose;
    this.onClose = null;
    onClose?.(error);
    if (error.code !== "CONNECTION_LOST") void this.#transport.close().catch(() => undefined);
  }
}

export type AdapterInfo = {
  /** What the adapter says it is ("ELM327 v1.5"); clones misreport it, so it's only shown. */
  version: string | null;
  /** Measured by the adapter at the OBD port (`ATRV`), in volts. */
  voltage: number | null;
  protocol: Protocol;
  /** Addresses of the ECUs that answered (7E8, 7E9…), in reply order. */
  ecus: string[];
  /** The service 01 PIDs they support. */
  supported: SupportedPids;
};

export type ConnectStep = "initialising" | "searching";

/** Up to ~15 s on the older protocols, whose initialisation is slow. */
const SEARCH_TIMEOUT_MS = 20_000;

/** Sets the adapter up, finds the car's protocol and the ECUs that answer. */
export async function initialise(
  elm: Elm327,
  onStep?: (step: ConnectStep) => void,
): Promise<AdapterInfo> {
  onStep?.("initialising");
  await elm.send("ATZ", 5_000);
  await expectOk(elm, "ATE0");
  // Optional: an old clone that refuses one still works (spaces are stripped when parsing anyway).
  for (const command of ["ATL0", "ATS0", "ATAT1"]) await elm.send(command);
  // Required: headers tell the ECUs apart, and the automatic search finds the protocol.
  await expectOk(elm, "ATH1");
  await expectOk(elm, "ATSP0");
  const version = (await elm.send("ATI")).find((line) => /ELM\s*327/i.test(line)) ?? null;
  const voltage = parseVoltage(await elm.send("ATRV"));

  onStep?.("searching");
  const lines = await elm.send("0100", SEARCH_TIMEOUT_MS);
  const status = lines.length === 1 ? elmFailure(lines[0]) : null;
  if (status === "NOT_UNDERSTOOD" || status === "BUFFER_FULL" || status === "LOW_POWER") {
    throw new ObdError("ADAPTER_ERROR", `The adapter answered "${lines[0]}".`);
  }
  if (status && status !== "DATA_ERROR") {
    throw new ObdError("NO_VEHICLE", "The car didn't answer the adapter.");
  }
  const protocol = parseProtocol(await elm.send("ATDPN"));
  if (!protocol) throw new ObdError("ADAPTER_ERROR", "The adapter didn't report a protocol.");

  const reply = parseObdReply(lines, protocol);
  const ecus = reply.ok
    ? [
        ...new Set(
          reply.messages
            .filter(({ bytes }) => bytes[0] === 0x41 && bytes[1] === 0x00)
            .map(({ ecu }) => ecu),
        ),
      ]
    : [];
  if (ecus.length === 0) throw new ObdError("NO_VEHICLE", "No control unit answered.");
  const supported = await discoverSupportedPids(elm, protocol, lines);
  return { version, voltage, protocol, ecus, supported };
}

async function expectOk(elm: Elm327, command: string) {
  const lines = await elm.send(command);
  if (!lines.some((line) => line.toUpperCase() === "OK")) {
    throw new ObdError("ADAPTER_ERROR", `The adapter refused ${command}.`);
  }
}
