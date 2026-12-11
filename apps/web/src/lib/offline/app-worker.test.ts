import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: vi.fn() }));

/** A fake service worker container, registration and installing worker. */
function fakeWorkers({ controlled }: { controlled: boolean }) {
  const worker = Object.assign(new EventTarget(), { state: "installing", postMessage: vi.fn() });
  const registration = Object.assign(new EventTarget(), {
    waiting: null,
    installing: worker,
    update: vi.fn(() => Promise.resolve()),
  });
  const container = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null,
    register: vi.fn(() => Promise.resolve(registration)),
  });
  vi.stubGlobal("navigator", { ...navigator, serviceWorker: container });
  const install = () => {
    worker.state = "installed";
    registration.dispatchEvent(new Event("updatefound"));
    worker.dispatchEvent(new Event("statechange"));
  };
  return { worker, container, install };
}

const reload = vi.fn();
/** Presses the toast's Reload button. */
const pressReload = () =>
  (vi.mocked(toast).mock.calls.at(-1)?.[1]?.action as unknown as { onClick: () => void }).onClick();

beforeEach(() => {
  vi.resetModules(); // registerAppWorker runs once per page
  vi.stubGlobal("location", { ...window.location, reload });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("registerAppWorker", () => {
  it("installs quietly on the first visit: nothing to update, nothing reloads", async () => {
    const { container, install } = fakeWorkers({ controlled: false });
    const { registerAppWorker } = await import("@/lib/offline/app-worker");
    registerAppWorker();
    await vi.waitFor(() => expect(container.register).toHaveBeenCalled());

    install();
    container.dispatchEvent(new Event("controllerchange")); // clients.claim()
    expect(toast).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("offers a new version and reloads only when asked", async () => {
    const { worker, container, install } = fakeWorkers({ controlled: true });
    const { registerAppWorker } = await import("@/lib/offline/app-worker");
    registerAppWorker();
    await vi.waitFor(() => expect(container.register).toHaveBeenCalled());

    install();
    expect(toast).toHaveBeenCalledWith("A new version of AutoMate is ready.", expect.anything());
    expect(reload).not.toHaveBeenCalled();

    pressReload();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    container.dispatchEvent(new Event("controllerchange"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("asks before reloading when another tab took the new version", async () => {
    const { container } = fakeWorkers({ controlled: true });
    const { registerAppWorker } = await import("@/lib/offline/app-worker");
    registerAppWorker();
    await vi.waitFor(() => expect(container.register).toHaveBeenCalled());

    container.dispatchEvent(new Event("controllerchange"));
    expect(reload).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("AutoMate was updated in another tab.", expect.anything());
  });
});
