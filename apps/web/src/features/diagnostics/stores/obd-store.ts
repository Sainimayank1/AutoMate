import { create } from "zustand";
import { persist } from "zustand/middleware";

import { openBleTransport } from "../obd/ble-transport";
import { type AdapterInfo, type ConnectStep, Elm327, initialise } from "../obd/elm327";
import { ObdError } from "../obd/errors";
import { openSerialTransport } from "../obd/serial-transport";
import type { ObdTransport, TransportKind } from "../obd/transport";

/** Opening a link shows the browser's device list, so it must run straight from a tap. */
const OPENERS: Record<TransportKind, () => Promise<ObdTransport>> = {
  BLE: openBleTransport,
  SERIAL: openSerialTransport,
  // Left out of production builds entirely.
  SIMULATED: import.meta.env.DEV
    ? () => import("../obd/simulator-transport").then((module) => module.openSimulatorTransport())
    : () => Promise.reject(new ObdError("UNSUPPORTED", "No simulator in this build.")),
};

export type ConnectedAdapter = AdapterInfo & {
  transport: TransportKind;
  name: string;
  /** The vehicle that was active when it connected: readings belong to that car. */
  vehicleId: string;
  /** When these facts were read from the adapter (ISO time). */
  readAt: string;
};

export type ObdConnection =
  | { state: "idle" }
  | { state: "connecting"; transport: TransportKind; step: "linking" | ConnectStep }
  | { state: "connected"; adapter: ConnectedAdapter }
  | { state: "failed"; transport: TransportKind; error: ObdError };

type ObdState = {
  connection: ObdConnection;
  /** The user confirmed parked use, once per device. */
  parkedConfirmed: boolean;
  confirmParked: () => void;
  connect: (transport: TransportKind, vehicleId: string) => Promise<void>;
  disconnect: () => Promise<void>;
};

/** The live session stays outside React state; one at a time. */
let session: Elm327 | null = null;

/** The connected session, for the readers above it (live data). */
export const obdSession = () => session;

/** Client state only: the adapter lives on this device, nothing here comes from the API. */
export const useObdStore = create<ObdState>()(
  persist(
    (set, get) => ({
      connection: { state: "idle" },
      parkedConfirmed: false,
      confirmParked: () => set({ parkedConfirmed: true }),

      async connect(kind, vehicleId) {
        if (session || get().connection.state === "connecting") return;
        set({ connection: { state: "connecting", transport: kind, step: "linking" } });
        const failed = (error: unknown) =>
          set({ connection: { state: "failed", transport: kind, error: toObdError(error) } });

        let transport: ObdTransport;
        try {
          transport = await OPENERS[kind]();
        } catch (error) {
          failed(error);
          return;
        }
        // Disconnect was pressed while the link was opening.
        if (get().connection.state !== "connecting") {
          await transport.close().catch(() => undefined);
          return;
        }

        const elm = new Elm327(transport);
        session = elm;
        elm.onClose = (error) => {
          if (session !== elm) return;
          session = null;
          failed(error);
        };
        try {
          const info = await initialise(elm, (step) =>
            set({ connection: { state: "connecting", transport: kind, step } }),
          );
          if (session !== elm) return;
          set({
            connection: {
              state: "connected",
              adapter: {
                ...info,
                transport: kind,
                name: transport.name,
                vehicleId,
                readAt: new Date().toISOString(),
              },
            },
          });
        } catch (error) {
          // A disconnect meanwhile already reset the state.
          if (session !== elm) return;
          session = null;
          await elm.close();
          failed(error);
        }
      },

      async disconnect() {
        const elm = session;
        session = null;
        set({ connection: { state: "idle" } });
        await elm?.close();
      },
    }),
    {
      name: "automate.diagnostics",
      partialize: (state) => ({ parkedConfirmed: state.parkedConfirmed }),
    },
  ),
);

function toObdError(error: unknown): ObdError {
  return error instanceof ObdError
    ? error
    : new ObdError("ADAPTER_ERROR", "Something went wrong talking to the adapter.", {
        cause: error,
      });
}
