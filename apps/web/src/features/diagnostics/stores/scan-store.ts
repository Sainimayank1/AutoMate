import { create } from "zustand";

import { type DtcScan, runDtcScan } from "../obd/dtc-scan";
import type { TransportKind } from "../obd/transport";
import { obdSession, useObdStore } from "./obd-store";

type ScanState = {
  scan: DtcScan | null;
  /** The car and the adapter it was read with: a scan belongs to that vehicle. */
  vehicleId: string | null;
  transport: TransportKind | null;
  scanning: boolean;
  start: () => void;
};

/** Ignores updates from a scan that a newer one replaced. */
let current: symbol | null = null;

/** The last fault code scan: on this device only, until the next scan (saving is phase 4). */
export const useScanStore = create<ScanState>()((set, get) => ({
  scan: null,
  vehicleId: null,
  transport: null,
  scanning: false,

  start() {
    const { connection } = useObdStore.getState();
    const elm = obdSession();
    if (get().scanning || connection.state !== "connected" || !elm) return;
    const { adapter } = connection;
    const run = Symbol("scan");
    current = run;
    set({ scan: null, vehicleId: adapter.vehicleId, transport: adapter.transport, scanning: true });
    void runDtcScan({
      elm,
      protocol: adapter.protocol,
      supported: adapter.supported,
      onUpdate: (scan) => current === run && set({ scan }),
    }).finally(() => current === run && set({ scanning: false }));
  },
}));
