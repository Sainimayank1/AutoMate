import type { FuelStationDetails, StationFillUp } from "@automate/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSessionStore } from "@/stores/session-store";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import { fail, mockApi, type MockReply, ok, okPage, testUser, testVehicle } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

// Leaflet doesn't render in jsdom.
vi.mock("@/features/fuel/components/station-map", () => ({
  default: ({ name }: { name: string }) => <div data-testid="station-map">{name}</div>,
}));

const victoris = testVehicle();
const bike = testVehicle({
  id: "0190d4a2-0000-7000-8000-00000000b001",
  make: "Honda",
  model: "Activa",
  registrationNumber: "HR26BK1234",
});
const ID = "0190d4a2-0000-7000-8000-0000000005a1";
const STATION = `/fuel-stations/${ID}`;

const station: FuelStationDetails = {
  id: ID,
  source: "OSM",
  sourceId: "node/42",
  name: "IndianOil COCO Sector 29",
  address: "Sector 29, Gurugram",
  latitude: 28.4672,
  longitude: 77.0647,
  stats: {
    visits: 3,
    totalAmount: "5550.05",
    averageAmount: "1850.02",
    quantities: [{ unit: "L", visits: 3, total: "55.500", average: "18.500" }],
    firstVisit: "2026-11-10T08:30:00.000Z",
    lastVisit: "2026-11-14T08:30:00.000Z",
    vehicles: [
      {
        vehicleId: victoris.id,
        visits: 2,
        totalAmount: "5050.00",
        lastVisit: "2026-11-12T08:30:00.000Z",
      },
      {
        vehicleId: bike.id,
        visits: 1,
        totalAmount: "500.05",
        lastVisit: "2026-11-14T08:30:00.000Z",
      },
    ],
  },
  share: 36.4,
  months: [
    { month: "2026-10", visits: 1, totalAmount: "500.05" },
    { month: "2026-11", visits: 2, totalAmount: "5050.00" },
  ],
  mileage: [
    {
      vehicleId: victoris.id,
      fuelType: "PETROL",
      fullTanks: 4,
      observations: 3,
      mileage: "16.40",
      overall: { mileage: "16.10", observations: 21 },
    },
    {
      vehicleId: bike.id,
      fuelType: "PETROL",
      fullTanks: 1,
      observations: 0,
      mileage: null,
      overall: null,
    },
  ],
};
const fill = (overrides: Partial<StationFillUp> = {}): StationFillUp => ({
  id: "0190d4a2-0000-7000-8000-00000000f001",
  vehicleId: victoris.id,
  filledAt: "2026-11-12T08:30:00.000Z",
  fuelType: "PETROL",
  quantity: "20.500",
  pricePerUnit: "100.000",
  totalAmount: "2050.00",
  odometerKm: 9200,
  located: true,
  locationCapturedAt: null,
  stationId: ID,
  observation: null,
  ...overrides,
});

type Routes = Record<string, (config: InternalAxiosRequestConfig) => MockReply>;
const api = (routes: Routes) =>
  mockApi((config) => {
    const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
    return routes[key]?.(config) ?? fail(404, "NOT_FOUND", "Not found");
  });

beforeEach(() => {
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t" });
  useActiveVehicleStore.setState({ activeVehicleId: null });
});

describe("station details", () => {
  it("shows the station's figures from its fill-ups, every vehicle's, and filters them", async () => {
    const calls = api({
      // Archived vehicles are asked for separately: none here.
      "GET /vehicles": (config) =>
        okPage((config.params as { archived?: boolean })?.archived ? [] : [victoris, bike]),
      [`GET ${STATION}`]: () => ok(station),
      [`GET ${STATION}/fill-ups`]: () =>
        okPage([
          fill({ located: false, observation: { mileage: "12.30", distanceKm: 400 } }),
          fill({ id: "f2", vehicleId: bike.id, filledAt: "2026-11-14T08:30:00.000Z" }),
        ]),
    });
    renderApp(`/fuel/stations/${ID}`);
    const user = userEvent.setup();

    expect(
      await screen.findByRole("heading", { name: "IndianOil COCO Sector 29" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Confirmed by you")).toBeInTheDocument();
    expect(screen.getByText("From OpenStreetMap")).toBeInTheDocument();
    const summary = within(screen.getByRole("region", { name: "Summary" }));
    expect(summary.getByText("₹5,550.05")).toBeInTheDocument();
    expect(summary.getByText("2 of 3 visits")).toBeInTheDocument();
    expect(summary.getByText("First visit 10/11/2026")).toBeInTheDocument();
    expect(summary.getByText("36.4% of your fuel spend")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Spending at this station by month, Oct 26 to Nov 26" }),
    ).toBeInTheDocument();

    // Observed mileage: a figure from three observations, a sample size always, none below it.
    expect(screen.getByText("16.4 km/L")).toBeInTheDocument();
    expect(screen.getByText("3 observations from 4 full tanks here")).toBeInTheDocument();
    expect(screen.getByText("All its full tanks: 16.1 km/L (21)")).toBeInTheDocument();
    expect(screen.getByText("0 of 3 needed")).toBeInTheDocument();
    expect(screen.queryByText(/better fuel/i)).not.toBeInTheDocument();
    expect(
      await screen.findByText("Observed mileage after this fill-up: 12.3 km/L over 400 km"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open in Google Maps/ })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=28.4672,77.0647",
    );
    expect(await screen.findByTestId("station-map")).toBeInTheDocument();
    // Every vehicle by default, not the active one.
    expect(calls.find((call) => call.url === STATION)?.params).toEqual({});

    // A fill-up without a location can be removed from the station, not searched around.
    await user.click(
      await screen.findByRole("button", { name: "Actions for the fill-up on 12/11/2026" }),
    );
    expect(screen.getByRole("menuitem", { name: "Edit fill-up" })).toHaveAttribute(
      "href",
      `/fuel/${victoris.id}/${fill().id}/edit`,
    );
    expect(screen.queryByRole("menuitem", { name: "Change station" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(screen.getByLabelText("Vehicle"));
    await user.click(await screen.findByRole("option", { name: "Honda Activa" }));
    await waitFor(() =>
      expect(calls.filter((call) => call.url === STATION).at(-1)?.params).toEqual({
        vehicleId: bike.id,
      }),
    );
    expect(calls.filter((call) => call.url === `${STATION}/fill-ups`).at(-1)?.params).toEqual({
      vehicleId: bike.id,
      page: 1,
    });
  });

  it("renames the station and removes a fill-up that wasn't bought there", async () => {
    let name = station.name;
    const calls = api({
      "GET /vehicles": () => okPage([victoris]),
      [`GET ${STATION}`]: () => ok({ ...station, name }),
      [`PATCH ${STATION}`]: (config) => {
        name = (JSON.parse(String(config.data)) as { name: string }).name;
        return ok({ ...station, name });
      },
      [`GET ${STATION}/fill-ups`]: () => okPage([fill()]),
      [`DELETE /vehicles/${victoris.id}/fuel-entries/${fill().id}/station`]: () =>
        ok({ id: fill().id, vehicleId: victoris.id, stationName: null }),
    });
    renderApp(`/fuel/stations/${ID}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Rename" }));
    const field = screen.getByLabelText("Name");
    await user.clear(field);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter the station's name")).toBeInTheDocument();
    await user.type(field, "IndianOil Sector 29");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "IndianOil Sector 29" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Actions for the fill-up on 12/11/2026" }));
    expect(screen.getByRole("menuitem", { name: "Change station" })).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Remove from this station" }));
    await waitFor(() => expect(calls.some((call) => call.method === "delete")).toBe(true));
  });

  it("says when the station isn't one of yours", async () => {
    api({ "GET /vehicles": () => okPage([victoris]) });
    renderApp(`/fuel/stations/${ID}`);
    expect(await screen.findByText("Station not found")).toBeInTheDocument();
  });
});
