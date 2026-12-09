import type { FuelEntry, FuelLocation, StationCandidate } from "@automate/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/app/providers/app-providers";
import { IdentifyStation } from "@/features/fuel/components/identify-station";
import { useSessionStore } from "@/stores/session-store";
import { fail, mockApi, type MockReply, ok, testUser } from "@/test/mock-api";

const fill: FuelLocation = {
  id: "0190d4a2-0000-7000-8000-00000000f001",
  vehicleId: "0190d4a2-0000-7000-8000-00000000a001",
  filledAt: "2026-10-18T13:10:00.000Z",
  latitude: 28.4225,
  longitude: 77.0473,
  location: "Sohna Road, Gurugram, Haryana",
  // Logged three hours after the fill-up: the position may not be the pump.
  locationCapturedAt: "2026-10-18T16:10:00.000Z",
  stationId: null,
  stationName: null,
  fuelType: "PETROL",
  quantity: "29.000",
  totalAmount: "2750.65",
  odometerKm: 6110,
};
const STATION = `/vehicles/${fill.vehicleId}/fuel-entries/${fill.id}/station`;
const CANDIDATES = `${STATION}-candidates`;

const yours: StationCandidate = {
  stationId: "0190d4a2-0000-7000-8000-0000000005a1",
  source: "USER",
  sourceId: null,
  name: "HP Sohna Road",
  address: "Sohna Road, Gurugram",
  latitude: 28.4226,
  longitude: 77.0473,
  distanceM: 11,
  confidence: "POSSIBLE",
};
const shell: StationCandidate = {
  stationId: null,
  source: "OSM",
  sourceId: "node/42",
  name: "Shell Sohna Road",
  address: null,
  latitude: 28.4241,
  longitude: 77.0473,
  distanceM: 180,
  confidence: "POSSIBLE",
};

type Routes = Record<string, (config: InternalAxiosRequestConfig) => MockReply>;
const api = (routes: Routes) =>
  mockApi((config) => {
    const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
    return routes[key]?.(config) ?? fail(404, "NOT_FOUND", "Not found");
  });
const bodyOf = (config: InternalAxiosRequestConfig | undefined) =>
  JSON.parse(String(config?.data)) as Record<string, unknown>;
const linked = (stationName: string) => ok({ id: fill.id, vehicleId: fill.vehicleId, stationName });

function open(point = fill) {
  const onOpenChange = vi.fn();
  render(
    <AppProviders>
      <IdentifyStation fill={point} open onOpenChange={onOpenChange} />
    </AppProviders>,
  );
  return onOpenChange;
}

beforeEach(() => {
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t" });
});

describe("identify a fill-up's station", () => {
  it("offers your stations first, searches OpenStreetMap only when asked, links the one chosen", async () => {
    const calls = api({
      [`POST ${CANDIDATES}`]: (config) =>
        bodyOf(config).openStreetMap
          ? ok({ candidates: [yours, shell], openStreetMap: true })
          : ok({ candidates: [yours], openStreetMap: false }),
      [`PUT ${STATION}`]: () => linked("Shell Sohna Road"),
    });
    const onOpenChange = open();
    const user = userEvent.setup();

    expect(await screen.findByText("HP Sohna Road")).toBeInTheDocument();
    expect(screen.getByText("Your station")).toBeInTheDocument();
    expect(screen.getByText("11 m")).toBeInTheDocument();
    expect(screen.getByText(/Location recorded 3 h after this fill-up/)).toBeInTheDocument();
    expect(screen.queryByText("Shell Sohna Road")).not.toBeInTheDocument();
    expect(calls.map((call) => bodyOf(call))).toEqual([{ openStreetMap: false }]);

    await user.click(screen.getByRole("button", { name: /Search OpenStreetMap/ }));
    expect(await screen.findByText("Shell Sohna Road")).toBeInTheDocument();
    expect(screen.getByText("Station data © OpenStreetMap contributors")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Shell Sohna Road/ }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(bodyOf(calls.find((call) => call.method === "put"))).toEqual({
      openStreetMap: {
        sourceId: "node/42",
        name: "Shell Sohna Road",
        address: null,
        latitude: 28.4241,
        longitude: 77.0473,
      },
    });
  });

  it("saves a typed name, and removes a link that's wrong", async () => {
    const calls = api({
      [`POST ${CANDIDATES}`]: () => ok({ candidates: [], openStreetMap: false }),
      [`PUT ${STATION}`]: () => linked("HP Sector 14"),
      [`DELETE ${STATION}`]: () =>
        ok({ id: fill.id, vehicleId: fill.vehicleId, stationName: null }),
    });
    const onOpenChange = open({ ...fill, stationId: yours.stationId, stationName: yours.name });
    const user = userEvent.setup();

    expect(
      await screen.findByText("None of your stations are near this fill-up."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save station" }));
    expect(await screen.findByText("Enter the station's name")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Not listed?"), "HP Sector 14");
    await user.click(screen.getByRole("button", { name: "Save station" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(bodyOf(calls.find((call) => call.method === "put"))).toEqual({ name: "HP Sector 14" });

    await user.click(screen.getByRole("button", { name: "Remove station from this fill-up" }));
    await waitFor(() => expect(calls.some((call) => call.method === "delete")).toBe(true));
  });

  it("keeps your stations when OpenStreetMap can't be reached, and says so", async () => {
    api({
      [`POST ${CANDIDATES}`]: (config) =>
        bodyOf(config).openStreetMap
          ? fail(503, "SERVICE_UNAVAILABLE", "Couldn't search OpenStreetMap right now.")
          : ok({ candidates: [yours], openStreetMap: false }),
    });
    open({ ...fill, locationCapturedAt: fill.filledAt } satisfies Partial<FuelEntry> &
      FuelLocation);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /Search OpenStreetMap/ }));
    expect(await screen.findByText(/Couldn't search OpenStreetMap right now/)).toBeInTheDocument();
    expect(screen.getByText("HP Sohna Road")).toBeInTheDocument();
    expect(screen.queryByText(/Location recorded/)).not.toBeInTheDocument();
  });
});
