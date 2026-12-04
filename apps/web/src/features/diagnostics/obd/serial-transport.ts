import { fromBrowserError, ObdError } from "./errors";
import type { ObdTransport } from "./transport";

/**
 * The ELM327's default rate. Bluetooth (RFCOMM) links ignore it.
 * shortcut: USB adapters set to another rate fail to initialise; add a rate fallback when one appears.
 */
const BAUD_RATE = 38_400;

/**
 * Web Serial: a paired Classic Bluetooth adapter (Serial Port Profile; Chrome Android 138+,
 * desktop 117+) or a USB cable (desktop). Opens the browser's port list (needs a tap).
 */
export async function openSerialTransport(): Promise<ObdTransport> {
  if (!("serial" in navigator)) {
    throw new ObdError("UNSUPPORTED", "This browser has no Web Serial.");
  }
  let port: SerialPort;
  try {
    port = await navigator.serial.requestPort();
    await port.open({ baudRate: BAUD_RATE });
  } catch (error) {
    throw fromBrowserError(error, "CONNECTION_FAILED");
  }
  if (!port.readable || !port.writable) {
    await port.close().catch(() => undefined);
    throw new ObdError("CONNECTION_FAILED", "The port opened without a data stream.");
  }

  const info = port.getInfo();
  const reader = port.readable.getReader();
  const writer = port.writable.getWriter();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let closed = false;

  const transport: ObdTransport = {
    kind: "SERIAL",
    name: info.bluetoothServiceClassId
      ? "Bluetooth adapter (Classic)"
      : info.usbVendorId
        ? "USB adapter"
        : "Serial adapter",
    onData: null,
    onClose: null,
    async write(text) {
      await writer.write(encoder.encode(text));
    },
    async close() {
      if (closed) return;
      closed = true;
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
      writer.releaseLock();
      await port.close().catch(() => undefined);
      transport.onClose?.();
    },
  };

  // The read loop ends when the link drops (Android doesn't fire disconnect events for Bluetooth
  // ports, so a failed read is how a lost adapter shows) or when close() cancels it.
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        transport.onData?.(decoder.decode(value, { stream: true }));
      }
    } catch {
      // Reported below.
    }
    if (closed) return;
    closed = true;
    reader.releaseLock();
    writer.releaseLock();
    await port.close().catch(() => undefined);
    transport.onClose?.(new ObdError("CONNECTION_LOST", "The adapter disconnected."));
  })();

  return transport;
}
