import type { ObdError } from "./errors";

export type TransportKind = "BLE" | "SERIAL" | "SIMULATED";

/**
 * A text link to an ELM327-compatible adapter. Everything above it (the ELM327 session, OBD
 * decoding) is the same whatever carries the bytes, so a native bridge only needs this interface.
 */
export interface ObdTransport {
  readonly kind: TransportKind;
  /** What the user picked, as the browser names it ("OBDII", "USB adapter"). */
  readonly name: string;
  /** Sends ASCII text as given; resolves once it is written. */
  write(text: string): Promise<void>;
  /** Text as it arrives, in whatever pieces the link delivers. */
  onData: ((text: string) => void) | null;
  /** Called once, when the link drops (with the error) or after `close()` (without). */
  onClose: ((error?: ObdError) => void) | null;
  close(): Promise<void>;
}
