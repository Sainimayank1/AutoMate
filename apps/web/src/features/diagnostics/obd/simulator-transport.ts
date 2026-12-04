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
  // 21, 30 and 31 (no fuel level), then 42 (control module voltage), 46 (ambient, which never
  // answers), 4D and 4E.
  "0120": ["7E8 06 41 20 80 01 80 01"],
  "0140": ["7E8 06 41 40 44 0C 00 00"],
  // Check-engine light on, 2 codes, spark ignition; the evaporative system monitor not complete.
  "0101": ["7E8 06 41 01 82 07 65 04", "7E9 06 41 01 00 00 00 00"],
  // Stored P0301 and P0420, pending P0171, permanent P0420; the gearbox has none.
  "03": ["7E8 06 43 02 03 01 04 20", "7E9 02 43 00"],
  "07": ["7E8 04 47 01 01 71", "7E9 02 47 00"],
  "0A": ["7E8 04 4A 01 04 20"],
  // The freeze frame was stored for P0301.
  "020200": ["7E8 05 42 02 00 03 01"],
  "0121": ["7E8 04 41 21 00 2A"],
  "014D": ["7E8 04 41 4D 00 5A"],
  "0131": ["7E8 04 41 31 04 D2"],
  "014E": ["7E8 04 41 4E 0B B8"],
  "0130": ["7E8 03 41 30 1C"],
};

/** What the engine stored with P0301: pulling away under load, warm. PID → data bytes. */
const FREEZE_FRAME: Record<string, number[]> = {
  "0C": [0x21, 0x98],
  "05": [131],
  "0D": [42],
  "04": [184],
  "11": [71],
  "0F": [74],
  "0B": [58],
  "10": [0x04, 0xe2],
  "06": [131],
  "07": [134],
  "0E": [150],
  "42": [0x37, 0x78],
  "1F": [0x04, 0xec],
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
    const frozen = /^02([0-9A-F]{2})00$/.exec(command)?.[1];
    const stored = frozen && FREEZE_FRAME[frozen];
    const frame = stored && [
      `7E8 ${hex([stored.length + 3, 0x42, parseInt(frozen, 16), 0, ...stored])}`,
    ];
    const lines =
      live || frame || REPLIES[command] || (command.startsWith("AT") ? ["OK"] : ["NO DATA"]);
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
