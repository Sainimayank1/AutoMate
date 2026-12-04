import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSessionStore } from "@/stores/session-store";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import { fail, mockApi, okPage, testUser, testVehicle } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

import { ObdError } from "./obd/errors";
import { useLiveStore } from "./stores/live-store";
import { useObdStore } from "./stores/obd-store";
import { useScanStore } from "./stores/scan-store";

const victoris = testVehicle();

function api(vehicles = [victoris]) {
  return mockApi((config) =>
    config.url === "/vehicles" ? okPage(vehicles) : fail(404, "NOT_FOUND", "Not found"),
  );
}

beforeEach(async () => {
  await useObdStore.getState().disconnect();
  useObdStore.setState({ parkedConfirmed: false });
  useLiveStore.getState().stop();
  useLiveStore.setState({ paused: false, hidden: [] });
  useScanStore.setState({ scan: null, vehicleId: null, transport: null, scanning: false });
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t" });
  useActiveVehicleStore.setState({ activeVehicleId: null });
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("diagnostics", () => {
  it("connects to the simulated adapter after the parked confirmation", async () => {
    const user = userEvent.setup();
    api();
    renderApp("/diagnostics");

    const card = (await screen.findByRole("heading", { name: "OBD adapter" })).closest(
      "[data-slot=card]",
    ) as HTMLElement;
    expect(within(card).getByText("Not connected")).toBeInTheDocument();

    const options = within(card).getByRole("group", { name: "Connect adapter" });
    // jsdom has no Web Bluetooth or Web Serial: those say why they're off.
    expect(within(options).getByRole("button", { name: /Bluetooth LE adapter/ })).toBeDisabled();
    expect(within(options).getAllByText("Not available in this browser")).toHaveLength(2);
    await user.click(within(options).getByRole("button", { name: /Simulated adapter/ }));

    const dialog = await screen.findByRole("alertdialog", {
      name: "Use diagnostics only while parked",
    });
    await user.click(within(dialog).getByRole("button", { name: "I'm parked, continue" }));

    expect(await within(card).findByText("Connected")).toBeInTheDocument();
    expect(within(card).getByText("ISO 15765-4 CAN (11-bit, 500 kbaud)")).toBeInTheDocument();
    expect(within(card).getByText("7E8, 7E9")).toBeInTheDocument();
    expect(within(card).getByText("reports ELM327 v1.5")).toBeInTheDocument();
    expect(within(card).getByText(/12\.6\s*V/)).toBeInTheDocument();
    expect(within(card).getByText(/Simulated adapter: these aren't readings/)).toBeInTheDocument();
    expect(within(card).getByText(/^Last read:/)).toBeInTheDocument();
    expect(useObdStore.getState().parkedConfirmed).toBe(true);

    // One Disconnect for desktop (card header), one for mobile (by "Last read"); CSS shows one.
    await user.click(within(card).getAllByRole("button", { name: "Disconnect" })[0]);
    expect(await within(card).findByText("Not connected")).toBeInTheDocument();
  });

  it("asks for parked use only once per device", async () => {
    const user = userEvent.setup();
    useObdStore.setState({ parkedConfirmed: true });
    api();
    renderApp("/diagnostics");

    await user.click(await screen.findByRole("button", { name: /Simulated adapter/ }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(await screen.findByText("Connected")).toBeInTheDocument();
  });

  it("reconnects a lost link with the same kind of adapter", async () => {
    const user = userEvent.setup();
    useObdStore.setState({
      parkedConfirmed: true,
      connection: {
        state: "failed",
        transport: "SIMULATED",
        error: new ObdError("CONNECTION_LOST", "gone"),
      },
    });
    api();
    renderApp("/diagnostics");

    expect(await screen.findByText("Connection lost")).toBeInTheDocument();
    expect(screen.getByText(/The adapter stopped responding/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reconnect" }));
    expect(await screen.findByText("Connected")).toBeInTheDocument();
  });

  it("explains which browsers work when this one can't reach adapters", async () => {
    vi.stubEnv("DEV", false);
    api();
    renderApp("/diagnostics");

    expect(await screen.findByText("Not supported")).toBeInTheDocument();
    expect(screen.getByText(/Browsers on iPhone and iPad, Firefox and Safari/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Connect adapter" })).not.toBeInTheDocument();
  });

  it("needs a secure page", async () => {
    vi.stubEnv("DEV", false);
    Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
    api();
    renderApp("/diagnostics");

    expect(
      await screen.findByText(/Open AutoMate over a secure \(https\) connection/),
    ).toBeInTheDocument();
  });

  it("says what generic OBD-II can't cover on electric and hybrid cars", async () => {
    api([testVehicle({ fuelType: "ELECTRIC" })]);
    renderApp("/diagnostics");
    expect(
      await screen.findByText(/Electric cars mostly don't support generic OBD-II/),
    ).toBeInTheDocument();
  });

  it("asks for a vehicle first", async () => {
    api([]);
    renderApp("/diagnostics");
    expect(await screen.findByText("Add a vehicle first")).toBeInTheDocument();
  });
});

describe("live data", () => {
  async function connectSimulator() {
    useObdStore.setState({ parkedConfirmed: true });
    await useObdStore.getState().connect("SIMULATED", victoris.id);
    expect(useObdStore.getState().connection.state).toBe("connected");
  }

  const tile = (name: string) =>
    screen.getByText(name, { selector: "span" }).closest("button") as HTMLElement;

  it("asks for a connected adapter first", async () => {
    api();
    renderApp("/diagnostics/live");
    expect(await screen.findByText("Connect an adapter to see live data")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to overview" })).toHaveAttribute(
      "href",
      "/diagnostics",
    );
  });

  it("shows what the car reports, and a dash with the reason for what it doesn't", async () => {
    const user = userEvent.setup();
    await connectSimulator();
    api();
    const router = renderApp("/diagnostics/live");

    expect(
      await screen.findByRole(
        "button",
        { name: /^Engine speed: [\d,]+ rpm\. Show details$/ },
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Simulated adapter: these aren't readings/)).toBeInTheDocument();
    expect(within(tile("Fuel level")).getByText("Not supported by this car")).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(within(tile("Ambient air temperature")).getByText("No answer")).toBeInTheDocument(),
    );
    expect(within(tile("Ambient air temperature")).getByText("—")).toBeInTheDocument();
    expect(await screen.findByText(/^≈ [\d.]+ readings\/s$/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(useLiveStore.getState().running).toBe(false);
    await user.click(screen.getByRole("button", { name: "Resume" }));
    expect(useLiveStore.getState().running).toBe(true);

    // Leaving the page stops the reading.
    await router.navigate("/diagnostics");
    expect(await screen.findByRole("heading", { name: "OBD adapter" })).toBeInTheDocument();
    expect(useLiveStore.getState().running).toBe(false);
  });

  it("pauses while the car moves", async () => {
    await connectSimulator();
    useLiveStore.setState({
      paused: true,
      readings: { 0x0d: { state: "valid", value: 24, ecu: "7E8", at: Date.now() } },
    });
    api();
    renderApp("/diagnostics/live");
    expect(await screen.findByText(/Live data paused: the car reports/)).toHaveTextContent(
      "Live data paused: the car reports 24 km/h. It resumes when the car stops.",
    );
    expect(screen.queryByText("Sensors")).not.toBeInTheDocument();
  });
});

describe("fault codes", () => {
  it("asks for a connected adapter first", async () => {
    api();
    renderApp("/diagnostics/codes");
    expect(
      await screen.findByText("Connect an adapter to scan for fault codes"),
    ).toBeInTheDocument();
  });

  it("scans step by step and explains each code, with no way to clear them", async () => {
    const user = userEvent.setup();
    useObdStore.setState({ parkedConfirmed: true });
    await useObdStore.getState().connect("SIMULATED", victoris.id);
    api();
    renderApp("/diagnostics/codes");

    await user.click(await screen.findByRole("button", { name: "Scan for codes" }));
    expect(
      await screen.findByRole("button", { name: "Scan again" }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Simulated adapter: these aren't readings/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/^Scan finished/);

    const stored = screen.getByRole("region", { name: "Stored codes" });
    expect(within(stored).getByText("P0301")).toBeInTheDocument();
    expect(await within(stored).findByText("Cylinder 1 Misfire Detected")).toBeInTheDocument();
    expect(within(stored).getByText("Get it checked promptly")).toBeInTheDocument();
    expect(
      within(stored).getByText("Powertrain · Ignition system or misfire ·", { exact: false }),
    ).toBeInTheDocument();
    const pending = screen.getByRole("region", { name: "Pending codes" });
    expect(within(pending).getByText("P0171")).toBeInTheDocument();
    expect(within(pending).getByText("Keep an eye on it")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Permanent codes" })).toBeInTheDocument();

    const summary = screen.getByRole("region", { name: "Scan summary" });
    expect(within(summary).getByText("On")).toBeInTheDocument();

    const frame = screen
      .getByRole("heading", { name: "Freeze frame · P0301" })
      .closest("[data-slot=card]") as HTMLElement;
    expect(within(frame).getByText("2,150 rpm")).toBeInTheDocument();
    expect(within(frame).getByText("Stored by 7E8 (engine)")).toBeInTheDocument();
    expect(screen.getByText("Not complete")).toBeInTheDocument();
    expect(screen.getByText("28")).toBeInTheDocument();

    await user.click(within(stored).getAllByRole("button", { name: "Possible causes" })[0]);
    expect(within(stored).getByText(/Ignition coil of cylinder 1 faulty/)).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: /clear/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/healthy|all good/i)).not.toBeInTheDocument();
  });
});
