import { fromBrowserError, ObdError } from "./errors";
import type { ObdTransport } from "./transport";

/**
 * GATT layouts of ELM327-style BLE adapters. There's no standard one, and Web Bluetooth reaches
 * only services named up front: an adapter using another layout can't be reached at all.
 */
const PROFILES = [
  // OBDLink CX (documented by OBDLink) and many clones.
  { service: 0xfff0, notify: 0xfff1, write: 0xfff2 },
  // HM-10-style clones: one characteristic for both directions.
  { service: 0xffe0, notify: 0xffe1, write: 0xffe1 },
  // Vgate iCar Pro BLE.
  { service: 0x18f0, notify: 0x2af0, write: 0x2af1 },
] as const;

/** BLE's default payload. shortcut: no MTU negotiation on the web; ELM commands are shorter anyway. */
const CHUNK_BYTES = 20;
/** A hanging `gatt.connect()` can't be aborted, so stop waiting for it. */
const CONNECT_TIMEOUT_MS = 15_000;

/** Opens the browser's Bluetooth device list (needs a tap), then the adapter's serial service. */
export async function openBleTransport(): Promise<ObdTransport> {
  if (!("bluetooth" in navigator)) {
    throw new ObdError("UNSUPPORTED", "This browser has no Web Bluetooth.");
  }
  let device: BluetoothDevice;
  try {
    device = await navigator.bluetooth.requestDevice({
      // Adapters rarely advertise their service, so filtering on it would hide them.
      acceptAllDevices: true,
      optionalServices: PROFILES.map((profile) => profile.service),
    });
  } catch (error) {
    throw fromBrowserError(error, "CONNECTION_FAILED");
  }
  const gatt = device.gatt;
  if (!gatt) throw new ObdError("NOT_AN_ADAPTER", "This device has no Bluetooth LE services.");

  try {
    const server = await withTimeout(gatt.connect(), CONNECT_TIMEOUT_MS);
    for (const profile of PROFILES) {
      const service = await server.getPrimaryService(profile.service).catch(() => null);
      if (!service) continue;
      const notify = await service.getCharacteristic(profile.notify);
      const write =
        profile.write === profile.notify ? notify : await service.getCharacteristic(profile.write);
      return await start(device, notify, write);
    }
  } catch (error) {
    gatt.disconnect();
    throw fromBrowserError(error, "CONNECTION_FAILED");
  }
  gatt.disconnect();
  throw new ObdError("NOT_AN_ADAPTER", "This Bluetooth device isn't a supported OBD adapter.");
}

async function start(
  device: BluetoothDevice,
  notify: BluetoothRemoteGATTCharacteristic,
  write: BluetoothRemoteGATTCharacteristic,
): Promise<ObdTransport> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let closed = false;

  const transport: ObdTransport = {
    kind: "BLE",
    name: device.name || "Bluetooth LE adapter",
    onData: null,
    onClose: null,
    async write(text) {
      const bytes = encoder.encode(text);
      for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
        const piece = bytes.slice(offset, offset + CHUNK_BYTES);
        // Wait for each write's acknowledgement where the adapter offers it (OBDLink asks for this).
        if (write.properties.write) await write.writeValueWithResponse(piece);
        else await write.writeValueWithoutResponse(piece);
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      detach();
      await notify.stopNotifications().catch(() => undefined);
      device.gatt?.disconnect();
      transport.onClose?.();
    },
  };

  const onValue = () => {
    if (notify.value) transport.onData?.(decoder.decode(notify.value, { stream: true }));
  };
  const onDisconnected = () => {
    if (closed) return;
    closed = true;
    detach();
    transport.onClose?.(new ObdError("CONNECTION_LOST", "The adapter disconnected."));
  };
  function detach() {
    notify.removeEventListener("characteristicvaluechanged", onValue);
    device.removeEventListener("gattserverdisconnected", onDisconnected);
  }

  notify.addEventListener("characteristicvaluechanged", onValue);
  device.addEventListener("gattserverdisconnected", onDisconnected);
  await notify.startNotifications();
  return transport;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new ObdError("CONNECTION_FAILED", "The adapter didn't accept the connection.")),
      ms,
    );
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
