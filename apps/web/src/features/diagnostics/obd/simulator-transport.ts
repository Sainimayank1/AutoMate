import type { ObdTransport } from "./transport";

/**
 * Development only (imported behind `import.meta.env.DEV`): a pretend ELM327 on a pretend car,
 * so the feature can be built without hardware. It speaks the adapter's text protocol (echo until
 * ATE0, spaces until ATS0, replies in 20-character pieces like BLE) so every layer above runs for
 * real. Its readings are marked simulated everywhere and are never saved.
 */
const REPLIES: Record<string, string[]> = {
  ATZ: ["", "ELM327 v1.5"],
  ATI: ["ELM327 v1.5"],
  ATRV: ["12.6V"],
  ATDPN: ["A6"],
  // ISO 15765-4 CAN 11-bit: the engine (7E8) and the gearbox (7E9, speed only) answer.
  "0100": ["SEARCHING...", "7E8 06 41 00 BE 3F 80 13 00", "7E9 06 41 00 00 08 00 00 00"],
  // 21 (no fuel level), then 42 (control module voltage) and 46 (ambient, which never answers).
  "0120": ["7E8 06 41 20 80 00 00 01"],
  "0140": ["7E8 06 41 40 44 00 00 00"],
};

/** A parked car idling and warming up, `t` seconds after connecting: PID → data bytes. */
function engine(t: number): Record<string, number[]> {
  const word = (value: number) => [Math.floor(value / 256) & 0xff, Math.round(value) % 256];
  const rpm = 800 + Math.round(25 * Math.sin(t));
  return {
    "0C": word(rpm * 4),
    "05": [Math.round(Math.min(88, 62 + t / 4)) + 40],
    "0D": [0],
    "04": [58 + Math.round(3 * Math.sin(t / 2))],
    "11": [36],
    "0F": [74],
    "0B": [31 + Math.round(Math.sin(t))],
    "10": word(342 + Math.round(15 * Math.sin(t))),
    "06": [126 + Math.round(2 * Math.sin(t / 3))],
    "07": [132],
    "0E": [141],
    "42": word(14_100),
    "1F": word(Math.round(t)),
  };
}

const hex = (bytes: number[]) =>
  bytes.map((byte) => byte.toString(16).toUpperCase().padStart(2, "0")).join(" ");

const PIECE = 20;

export function openSimulatorTransport(): Promise<ObdTransport> {
  let echo = true;
  let spaces = true;
  let closed = false;
  const connectedAt = Date.now();

  function reply(command: string): string {
    if (command === "ATE0") echo = false;
    if (command === "ATS0") spaces = false;
    if (command === "ATZ") {
      echo = true;
      spaces = true;
    }
    const pid = /^01([0-9A-F]{2})$/.exec(command)?.[1];
    const data = pid && engine((Date.now() - connectedAt) / 1000)[pid];
    const live = data && [
      `7E8 ${hex([data.length + 2, 0x41, parseInt(pid, 16), ...data])}`,
      ...(pid === "0D" ? [`7E9 ${hex([3, 0x41, 0x0d, ...data])}`] : []),
    ];
    const lines = live || REPLIES[command] || (command.startsWith("AT") ? ["OK"] : ["NO DATA"]);
    // ATS0 removes spaces between hex bytes only, not from text ("ELM327 v1.5", "NO DATA").
    const body = lines.map((line) =>
      spaces || !/^[0-9A-F ]+$/.test(line) ? line : line.replace(/ /g, ""),
    );
    return [...(echo ? [command] : []), ...body].join("\r") + "\r\r>";
  }

  const transport: ObdTransport = {
    kind: "SIMULATED",
    name: "Simulated adapter",
    onData: null,
    onClose: null,
    async write(text) {
      if (closed) throw new DOMException("Closed", "NetworkError");
      const out = reply(text.trim().toUpperCase());
      for (let offset = 0; offset < out.length; offset += PIECE) {
        const piece = out.slice(offset, offset + PIECE);
        setTimeout(() => !closed && transport.onData?.(piece), 5 + offset / 4);
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      transport.onClose?.();
    },
  };
  return Promise.resolve(transport);
}
