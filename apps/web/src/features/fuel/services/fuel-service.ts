import type {
  CreateFuelEntryValues,
  FuelEntry,
  FuelEntryListQuery,
  FuelLocation,
  FuelLocationQuery,
  FuelStationDetails,
  FuelStationLinkValues,
  FuelSummary,
  ReverseGeocodeResult,
  StationCandidates,
  StationFillUp,
  StationRanking,
  StationSort,
  StationsSummary,
  UpdateFuelEntryValues,
} from "@automate/shared";

import { request, requestAllPages, requestPage } from "@/lib/api-client";

const entries = (vehicleId: string) => `/vehicles/${vehicleId}/fuel-entries`;

/** Map filters; none means every vehicle, all dates and fuels. */
export type FuelLocationParams = Omit<Partial<FuelLocationQuery>, "page" | "pageSize">;

/** List filters; the API defaults the rest (page 1, 20 per page, every fill-up). */
export type FuelListParams = Partial<FuelEntryListQuery>;

/** Fuel endpoints, nested under the vehicle. Every call is scoped to the signed-in user by the API. */
export const fuelService = {
  /** One page, newest first. */
  list: (vehicleId: string, params: FuelListParams = {}) =>
    requestPage<FuelEntry>({ url: entries(vehicleId), params }),
  summary: (vehicleId: string) =>
    request<FuelSummary>({ url: `/vehicles/${vehicleId}/fuel-summary` }),
  get: (vehicleId: string, id: string) =>
    request<FuelEntry>({ url: `${entries(vehicleId)}/${id}` }),
  create: (vehicleId: string, values: CreateFuelEntryValues) =>
    request<FuelEntry>({ method: "POST", url: entries(vehicleId), data: values }),
  update: (vehicleId: string, id: string, values: UpdateFuelEntryValues) =>
    request<FuelEntry>({ method: "PATCH", url: `${entries(vehicleId)}/${id}`, data: values }),
  remove: (vehicleId: string, id: string) =>
    request<void>({ method: "DELETE", url: `${entries(vehicleId)}/${id}` }),
  /**
   * Every located fill-up the filters match, for the map (all pages).
   * shortcut: fetches the whole filtered set 100 at a time; load by viewport when histories reach
   * the thousands.
   */
  locations: (params: FuelLocationParams) =>
    requestAllPages<FuelLocation>({ url: "/fuel-locations", params }),
  /** Stations that may be where a fill-up was bought; OpenStreetMap is searched only when asked. */
  stationCandidates: (vehicleId: string, id: string, openStreetMap: boolean) =>
    request<StationCandidates>({
      method: "POST",
      url: `${entries(vehicleId)}/${id}/station-candidates`,
      data: { openStreetMap },
    }),
  setStation: (vehicleId: string, id: string, link: FuelStationLinkValues) =>
    request<FuelEntry>({ method: "PUT", url: `${entries(vehicleId)}/${id}/station`, data: link }),
  removeStation: (vehicleId: string, id: string) =>
    request<FuelEntry>({ method: "DELETE", url: `${entries(vehicleId)}/${id}/station` }),
  /** One of your stations with its figures, filtered like the map. */
  station: (id: string, params: FuelLocationParams) =>
    request<FuelStationDetails>({ url: `/fuel-stations/${id}`, params }),
  /** One page of a station's fill-ups, newest first. */
  stationFillUps: (id: string, params: FuelLocationParams & { page?: number }) =>
    requestPage<StationFillUp>({ url: `/fuel-stations/${id}/fill-ups`, params }),
  /** One page of your stations, ranked, filtered like the map. */
  stations: (params: FuelLocationParams & { sort: StationSort; page: number }) =>
    requestPage<StationRanking>({ url: "/fuel-stations", params }),
  stationsSummary: (params: FuelLocationParams) =>
    request<StationsSummary>({ url: "/fuel-stations/summary", params }),
  renameStation: (id: string, name: string) =>
    request<FuelStationDetails>({ method: "PATCH", url: `/fuel-stations/${id}`, data: { name } }),
  /** The address at the device's position, for the add form's automatic location. */
  addressAt: (latitude: number, longitude: number) =>
    request<ReverseGeocodeResult>({
      method: "POST",
      url: "/geocode/reverse",
      data: { latitude, longitude },
    }),
};
