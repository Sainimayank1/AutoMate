export type ObdErrorCode =
  /** This browser can't reach adapters (no Web Bluetooth / Web Serial, or not a secure page). */
  | "UNSUPPORTED"
  /** The browser's device list was closed without a choice (or it was empty). */
  | "CANCELLED"
  /** The browser or the site's policy refused access. */
  | "PERMISSION_DENIED"
  /** The chosen device has none of the known OBD adapter services. */
  | "NOT_AN_ADAPTER"
  /** The link couldn't be opened (out of range, busy in another app). */
  | "CONNECTION_FAILED"
  /** The link dropped, or was closed while a command was waiting. */
  | "CONNECTION_LOST"
  /** The adapter didn't finish a reply in time. */
  | "TIMEOUT"
  /** The adapter answered, but not like an ELM327 (or refused a required set-up command). */
  | "ADAPTER_ERROR"
  /** The adapter works, but the car didn't answer (ignition off, unsupported car). */
  | "NO_VEHICLE"
  /** A command outside the read-only allowlist; never sent. */
  | "COMMAND_BLOCKED";

export class ObdError extends Error {
  readonly code: ObdErrorCode;

  constructor(code: ObdErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ObdError";
    this.code = code;
  }
}

/** Errors from the browser's device pickers (`requestDevice`, `requestPort`) and links. */
export function fromBrowserError(error: unknown, fallback: ObdErrorCode): ObdError {
  if (error instanceof ObdError) return error;
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  switch (name) {
    case "NotFoundError":
      return new ObdError("CANCELLED", "No adapter was chosen.", { cause: error });
    case "SecurityError":
    case "NotAllowedError":
      return new ObdError("PERMISSION_DENIED", "The browser didn't allow access.", {
        cause: error,
      });
    case "NotSupportedError":
      return new ObdError("UNSUPPORTED", "This browser can't reach the adapter.", {
        cause: error,
      });
    default:
      return new ObdError(fallback, "Couldn't reach the adapter.", { cause: error });
  }
}
