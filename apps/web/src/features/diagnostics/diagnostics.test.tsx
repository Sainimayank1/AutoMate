import {
  type DiagnosticCodeHistory,
  type DiagnosticScanDetail,
  OBD_LIVE_PIDS,
} from "@automate/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSessionStore } from "@/stores/session-store";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import { fail, mockApi, ok, okPage, testUser, testVehicle } from "@/test/mock-api";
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
  useScanStore.setState({
    scan: null,
    adapter: null,
    id: null,
    vin: null,
    saved: false,
    scanning: false,
  });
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
    // A simulated scan is never saved.
    expect(screen.queryByRole("button", { name: /^Save to/ })).not.toBeInTheDocument();
  });

  it("saves a real adapter's scan, asking first when the car's VIN doesn't match", async () => {
    const user = userEvent.setup();
    useObdStore.setState({ parkedConfirmed: true });
    await useObdStore.getState().connect("SIMULATED", victoris.id);
    useScanStore.getState().start();
    await vi.waitFor(() => expect(useScanStore.getState().scanning).toBe(false), {
      timeout: 5000,
    });
    // Stands in for a Bluetooth adapter: the simulator's scan itself is never saveable.
    const { adapter } = useScanStore.getState();
    useScanStore.setState({
      adapter: { ...adapter!, transport: "BLE", name: "OBDLink CX" },
      vin: "MA3ZZZ11111111111",
    });
    const owned = testVehicle({ vin: "MA3ZZZ22222222222" });
    const calls = mockApi((config) => {
      if (config.url === "/vehicles") return okPage([owned]);
      if (config.method === "post") return ok(savedScan(), 201);
      return fail(404, "NOT_FOUND", "Not found");
    });
    renderApp("/diagnostics/codes");

    await user.click(await screen.findByRole("button", { name: "Save to Victoris" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Save to Victoris anyway?" });
    expect(dialog).toHaveTextContent(
      "The car reports VIN MA3ZZZ11111111111, which doesn't match Victoris's (MA3ZZZ22222222222).",
    );
    await user.click(within(dialog).getByRole("button", { name: "Save anyway" }));

    expect(await screen.findByText("Saved to Victoris's history.")).toBeInTheDocument();
    const { id } = useScanStore.getState();
    expect(screen.getByRole("link", { name: "View in history" })).toHaveAttribute(
      "href",
      `/diagnostics/history/${id}`,
    );
    const post = calls.find((call) => call.method === "post")!;
    expect(post.url).toBe(`/vehicles/${victoris.id}/diagnostic-scans`);
    const body = JSON.parse(post.data as string) as Record<string, unknown>;
    expect(body).toMatchObject({ id, transport: "BLE", adapterName: "OBDLink CX" });
    expect(JSON.stringify(body)).not.toContain("MA3ZZZ");
  });
});

const SCAN_ID = "0190d4a2-0000-7000-8000-0000000d0002";
const PREVIOUS_ID = "0190d4a2-0000-7000-8000-0000000d0001";

/** A saved scan as the API returns it: P0301 still there, P0171 gone since the previous one. */
function savedScan(overrides: Partial<DiagnosticScanDetail> = {}): DiagnosticScanDetail {
  return {
    id: SCAN_ID,
    vehicleId: victoris.id,
    scannedAt: "2026-12-03T09:30:00.000Z",
    transport: "BLE",
    adapterName: "OBDLink CX",
    adapterVersion: "ELM327 v1.5",
    protocol: "6",
    ecus: ["7E8"],
    supportedPids: [1, 2, 12, 13],
    steps: {
      STATUS: { state: "done" },
      STORED: { state: "done" },
      PENDING: { state: "done" },
      PERMANENT: { state: "unsupported" },
      FREEZE_FRAME: { state: "unsupported" },
      COUNTERS: { state: "failed", problem: "NO_ANSWER" },
    },
    status: "PARTIAL",
    milOn: true,
    confirmedCount: 1,
    statuses: [
      {
        ecu: "7E8",
        milOn: true,
        confirmedCount: 1,
        ignition: "SPARK",
        monitors: [{ name: "Misfire", state: "COMPLETE" }],
      },
    ],
    codes: [{ code: "P0301", kind: "STORED", ecu: "7E8" }],
    freezeFrame: null,
    counters: [],
    notes: null,
    changes: { new: 0, noLongerReported: 1 },
    createdAt: "2026-12-03T09:31:00.000Z",
    updatedAt: "2026-12-03T09:31:00.000Z",
    comparison: {
      previous: { id: PREVIOUS_ID, scannedAt: "2026-11-20T09:30:00.000Z" },
      complete: true,
      codes: [
        {
          code: "P0301",
          change: "STILL_REPORTED",
          kinds: ["STORED"],
          timesSeen: 2,
          recurring: false,
          streak: 2,
          repair: null,
        },
        {
          code: "P0171",
          change: "NO_LONGER_REPORTED",
          kinds: [],
          timesSeen: 1,
          recurring: false,
          streak: 0,
          repair: null,
        },
      ],
    },
    ...overrides,
  };
}

describe("diagnostic history", () => {
  const codes: DiagnosticCodeHistory[] = [
    {
      code: "P0301",
      kinds: ["STORED"],
      firstSeenAt: "2026-11-20T09:30:00.000Z",
      lastSeenAt: "2026-12-03T09:30:00.000Z",
      timesSeen: 2,
      inLatestScan: true,
      recurring: false,
      streak: 2,
      repair: null,
    },
  ];

  function historyApi(scans: DiagnosticScanDetail[]) {
    return mockApi((config) => {
      const url = config.url ?? "";
      if (url === "/vehicles") return okPage([victoris]);
      if (url.endsWith("/diagnostic-scans")) return okPage(scans);
      if (url.endsWith("/diagnostic-codes")) return okPage(codes);
      return fail(404, "NOT_FOUND", "Not found");
    });
  }

  it("says how to get a first saved scan", async () => {
    historyApi([]);
    renderApp("/diagnostics/history");
    expect(await screen.findByText("No saved scans yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to fault codes" })).toHaveAttribute(
      "href",
      "/diagnostics/codes",
    );
  });

  it("lists saved scans with what changed, and codes over time", async () => {
    const first = savedScan({
      id: PREVIOUS_ID,
      scannedAt: "2026-11-20T09:30:00.000Z",
      status: "COMPLETE",
      codes: [
        { code: "P0301", kind: "STORED", ecu: "7E8" },
        { code: "P0171", kind: "PENDING", ecu: "7E8" },
      ],
      changes: null,
    });
    historyApi([savedScan(), first]);
    renderApp("/diagnostics/history");

    const list = (await screen.findByRole("heading", { name: "Saved scans" })).closest(
      "[data-slot=card]",
    ) as HTMLElement;
    const rows = within(list).getAllByRole("link");
    expect(rows[0]).toHaveAttribute("href", `/diagnostics/history/${SCAN_ID}`);
    expect(rows[0]).toHaveTextContent("1 no longer reported");
    expect(within(rows[0]).getByText("Partial")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Light on")).toBeInTheDocument();
    expect(rows[1]).toHaveTextContent("First saved scan");

    const overTime = screen
      .getByRole("heading", { name: "Codes over time" })
      .closest("[data-slot=card]") as HTMLElement;
    expect(await within(overTime).findByText("P0301")).toBeInTheDocument();
    expect(within(overTime).getByText("In the latest scan")).toBeInTheDocument();
    expect(within(overTime).getByText("2 scans in a row")).toBeInTheDocument();
  });

  it("compares a scan with the previous one without calling a missing code repaired", async () => {
    const user = userEvent.setup();
    const calls = mockApi((config) => {
      const url = config.url ?? "";
      if (url === "/vehicles") return okPage([victoris]);
      if (url.endsWith(`/diagnostic-scans/${SCAN_ID}`)) {
        if (config.method === "patch") return ok(savedScan({ notes: "Coil swapped" }));
        if (config.method === "delete") return { status: 204 };
        return ok(savedScan());
      }
      if (url.endsWith("/diagnostic-scans")) return okPage([]);
      if (url.endsWith("/diagnostic-codes")) return okPage([]);
      return fail(404, "NOT_FOUND", "Not found");
    });
    renderApp(`/diagnostics/history/${SCAN_ID}`);

    const comparison = (
      await screen.findByRole("heading", { name: "Since the previous scan" })
    ).closest("[data-slot=card]") as HTMLElement;
    expect(within(comparison).getByRole("link")).toHaveAttribute(
      "href",
      `/diagnostics/history/${PREVIOUS_ID}`,
    );
    const still = within(comparison).getByRole("region", { name: "Still reported" });
    expect(within(still).getByText("P0301")).toBeInTheDocument();
    expect(within(still).getByText("2 scans in a row")).toBeInTheDocument();
    const gone = within(comparison).getByRole("region", { name: "No longer reported" });
    expect(within(gone).getByText("P0171")).toBeInTheDocument();
    expect(
      within(gone).getByText("Not reported in this scan. That alone doesn't mean it's repaired."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\b(fixed|resolved)\b/i)).not.toBeInTheDocument();
    expect(
      screen.getByText("OBDLink CX · Bluetooth LE adapter · reports ELM327 v1.5", { exact: false }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Scan steps" })).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: /Notes about this scan/ }), "Coil swapped");
    await user.click(screen.getByRole("button", { name: "Save notes" }));
    expect(await screen.findByText("Notes saved.")).toBeInTheDocument();
    const patch = calls.find((call) => call.method === "patch")!;
    expect(JSON.parse(patch.data as string)).toEqual({ notes: "Coil swapped" });

    await user.click(screen.getByRole("button", { name: "Delete scan" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete this scan?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete scan" }));
    expect(await screen.findByText("No saved scans yet")).toBeInTheDocument();
    expect(calls.some((call) => call.method === "delete")).toBe(true);
  });

  it("says when a scan isn't there", async () => {
    historyApi([]);
    renderApp(`/diagnostics/history/${SCAN_ID}`);
    expect(await screen.findByText("Scan not found")).toBeInTheDocument();
  });

  const repair = { recordId: "record-1", title: "Coil replaced", serviceDate: "2026-12-02" };

  it("names the repair logged between two scans, never calling the code fixed", async () => {
    const scan = savedScan();
    mockApi((config) => {
      const url = config.url ?? "";
      if (url === "/vehicles") return okPage([victoris]);
      if (url.endsWith(`/diagnostic-scans/${SCAN_ID}`)) {
        return ok({
          ...scan,
          comparison: {
            ...scan.comparison,
            codes: scan.comparison.codes.map((code) => ({ ...code, repair })),
          },
        });
      }
      return fail(404, "NOT_FOUND", "Not found");
    });
    renderApp(`/diagnostics/history/${SCAN_ID}`);

    const comparison = (
      await screen.findByRole("heading", { name: "Since the previous scan" })
    ).closest("[data-slot=card]") as HTMLElement;
    const still = within(comparison).getByRole("region", { name: "Still reported" });
    expect(still).toHaveTextContent("Still reported after the repair logged on 02/12/2026.");
    const gone = within(comparison).getByRole("region", { name: "No longer reported" });
    expect(gone).toHaveTextContent(
      "Not reported in this scan, after the repair logged on 02/12/2026. One scan alone doesn't confirm the fix.",
    );
    expect(within(gone).getByRole("link", { name: /repair logged/ })).toHaveAttribute(
      "href",
      `/maintenance/records/${victoris.id}/record-1`,
    );
    expect(screen.getByRole("link", { name: "Log repair for P0301" })).toHaveAttribute(
      "href",
      "/maintenance/records/new?faultCode=P0301",
    );
  });

  it("says what the scans since a code's repair reported", async () => {
    mockApi((config) => {
      const url = config.url ?? "";
      if (url === "/vehicles") return okPage([victoris]);
      if (url.endsWith("/diagnostic-scans")) return okPage([savedScan()]);
      if (url.endsWith("/diagnostic-codes")) {
        return okPage([{ ...codes[0], repair: { ...repair, scansSince: 1, reportedSince: true } }]);
      }
      return fail(404, "NOT_FOUND", "Not found");
    });
    renderApp("/diagnostics/history");

    const overTime = (await screen.findByRole("heading", { name: "Codes over time" })).closest(
      "[data-slot=card]",
    ) as HTMLElement;
    expect(
      await within(overTime).findByText(/Repair logged 02\/12\/2026, reported again since/),
    ).toBeInTheDocument();
    expect(within(overTime).getByRole("link", { name: "Coil replaced" })).toHaveAttribute(
      "href",
      `/maintenance/records/${victoris.id}/record-1`,
    );
    expect(
      within(overTime).getByRole("link", { name: "Log repair for P0301" }),
    ).toBeInTheDocument();
  });
});

describe("vehicle health", () => {
  const recurring: DiagnosticCodeHistory = {
    code: "P0301",
    kinds: ["STORED"],
    firstSeenAt: "2026-11-20T09:30:00.000Z",
    lastSeenAt: "2026-12-03T09:30:00.000Z",
    timesSeen: 3,
    inLatestScan: true,
    recurring: true,
    streak: 1,
    repair: null,
  };

  function healthApi(scans: DiagnosticScanDetail[]) {
    return mockApi((config) => {
      const url = config.url ?? "";
      if (url === "/vehicles") return okPage([victoris]);
      if (url === `/vehicles/${victoris.id}`) return ok(victoris);
      if (url.endsWith("/diagnostic-scans")) return okPage(scans);
      if (url.endsWith("/diagnostic-codes")) return okPage(scans.length ? [recurring] : []);
      return fail(404, "NOT_FOUND", "Not found");
    });
  }

  it("sums up the latest saved scan on the overview", async () => {
    healthApi([savedScan()]);
    renderApp("/diagnostics");

    const card = (await screen.findByRole("heading", { name: "Vehicle health" })).closest(
      "[data-slot=card]",
    ) as HTMLElement;
    const row = async (label: string) =>
      (await within(card).findByText(label)).nextElementSibling as HTMLElement;
    expect(await row("Check-engine light")).toHaveTextContent("On");
    expect(await row("Codes")).toHaveTextContent("P0301");
    expect(await row("Latest scan")).toHaveTextContent(
      "1 no longer reported since the previous scan",
    );
    expect(await row("Recurring")).toHaveTextContent("P0301");
    const supported = OBD_LIVE_PIDS.filter(({ pid }) => [1, 2, 12, 13].includes(pid)).length;
    expect(await row("Supported sensors")).toHaveTextContent(
      `${supported} of ${OBD_LIVE_PIDS.length}`,
    );
    expect(within(card).getByRole("link", { name: /View history/ })).toHaveAttribute(
      "href",
      "/diagnostics/history",
    );
  });

  it("says how to get a first scan, with no sensor count before an adapter", async () => {
    healthApi([]);
    renderApp("/diagnostics");

    const card = (await screen.findByRole("heading", { name: "Vehicle health" })).closest(
      "[data-slot=card]",
    ) as HTMLElement;
    expect(
      await within(card).findByText(/No saved scans yet. Scan for codes and save the scan/),
    ).toBeInTheDocument();
    expect(within(card).getByText("Connect an adapter to see")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Go to fault codes" })).toHaveAttribute(
      "href",
      "/diagnostics/codes",
    );
  });

  it("shows the latest saved scan on the vehicle page", async () => {
    healthApi([savedScan()]);
    renderApp(`/garage/${victoris.id}`);

    const card = (
      await screen.findByText("Diagnostics", { selector: "[data-slot=card-title]" })
    ).closest("[data-slot=card]") as HTMLElement;
    expect(await within(card).findByText("Check-engine light on")).toBeInTheDocument();
    expect(within(card).getByText("Codes reported").nextElementSibling).toHaveTextContent("P0301");
    expect((await within(card).findByText("Pattern")).nextElementSibling).toHaveTextContent(
      "P0301 recurring",
    );
    expect(within(card).getByRole("link", { name: "Open diagnostics" })).toHaveAttribute(
      "href",
      "/diagnostics",
    );
  });
});
