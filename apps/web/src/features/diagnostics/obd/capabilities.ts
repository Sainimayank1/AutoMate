import type { TransportKind } from "./transport";

export type ObdCapabilities = {
  /** Bluetooth and serial access exist only on https pages (and localhost). */
  secure: boolean;
  transports: Record<TransportKind, boolean>;
};

/** What this browser can reach. Chromium browsers only; never Safari, Firefox or iOS. */
export function obdCapabilities(): ObdCapabilities {
  const secure = window.isSecureContext;
  return {
    secure,
    transports: {
      BLE: secure && "bluetooth" in navigator,
      SERIAL: secure && "serial" in navigator,
      SIMULATED: import.meta.env.DEV,
    },
  };
}
