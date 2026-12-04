import { create } from "zustand";

import { type DtcScan, runDtcScan } from "../obd/dtc-scan";
import { readVin } from "../obd/obd-client";
import { type ConnectedAdapter, obdSession, useObdStore } from "./obd-store";

type ScanState = {
  scan: DtcScan | null;
  /** The adapter and the car it was read with: a scan belongs to that vehicle. */
  adapter: ConnectedAdapter | null;
  /** The id it's saved under, made when it starts: saving twice keeps one scan. */
  id: string | null;
  /** Read after the scan to confirm the car before saving, never saved; null when the car gave none. */
  vin: string | null;
  saved: boolean;
  scanning: boolean;
  start: () => void;
  markSaved: () => void;
};

/** Ignores updates from a scan that a newer one replaced. */
let current: symbol | null = null;

/** The last fault code scan: on this device only, until the next scan or the user saves it. */
export const useScanStore = create<ScanState>()((set, get) => ({
  scan: null,
  adapter: null,
  id: null,
  vin: null,
  saved: false,
  scanning: false,

  start() {
    const { connection } = useObdStore.getState();
    const elm = obdSession();
    if (get().scanning || connection.state !== "connected" || !elm) return;
    const { adapter } = connection;
    const run = Symbol("scan");
    current = run;
    set({ scan: null, adapter, id: crypto.randomUUID(), vin: null, saved: false, scanning: true });
    void runDtcScan({
      elm,
      protocol: adapter.protocol,
      supported: adapter.supported,
      onUpdate: (scan) => current === run && set({ scan }),
    })
      .then(async () => {
        // A simulated scan is never saved, so there's no car to confirm.
        if (adapter.transport === "SIMULATED") return;
        const vin = await readVin(elm, adapter.protocol).catch(() => null);
        if (current === run) set({ vin });
      })
      .finally(() => current === run && set({ scanning: false }));
  },

  markSaved: () => set({ saved: true }),
}));
