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
import { updateFuelEntrySchema } from "@automate/shared";

import { request, requestAllPages, requestPage } from "@/lib/api-client";
import { editable, requestOrQueue, saveCreate, saveDelete, saveEdit } from "@/lib/offline/save";
import { formatDate } from "@/utils/format";

const entries = (vehicleId: string) => `/vehicles/${vehicleId}/fuel-entries`;
/** How a queued fill-up is listed in "Waiting to sync". */
const fillUp = (vehicleId: string, filledAt: string | undefined) => ({
  entity: "fuel-entry",
  url: entries(vehicleId),
  label: filledAt ? `Fill-up · ${formatDate(filledAt)}` : "Fill-up",
  refs: [vehicleId],
});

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
  /** These three wait on the device when the API doesn't answer (offline.md §7). */
  create: (vehicleId: string, values: CreateFuelEntryValues) =>
    saveCreate<FuelEntry>(fillUp(vehicleId, values.filledAt), values),
  /** `seen`: the fill-up as the page loaded it. */
  update: (vehicleId: string, id: string, values: UpdateFuelEntryValues, seen?: FuelEntry) => {
    const target = fillUp(vehicleId, values.filledAt ?? seen?.filledAt);
    return saveEdit<FuelEntry>({ ...target, id, url: `${target.url}/${id}` }, values, seen);
  },
  remove: (entry: FuelEntry) => {
    const target = fillUp(entry.vehicleId, entry.filledAt);
    return saveDelete(
      { ...target, id: entry.id, url: `${target.url}/${entry.id}` },
      entry,
      editable(updateFuelEntrySchema),
    );
  },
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
  /** Waits on the device too; removing it twice is done. */
  removeStation: (vehicleId: string, id: string) =>
    requestOrQueue<FuelEntry>({
      entity: "fuel-entry",
      entityId: `${id}:station`,
      kind: "delete",
      method: "DELETE",
      url: `${entries(vehicleId)}/${id}/station`,
      label: "Fill-up station",
      refs: [vehicleId, id],
    }),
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
  /** Waits on the device too; the latest name wins. */
  renameStation: (id: string, name: string) =>
    saveEdit<FuelStationDetails>(
      { entity: "fuel-station", id, url: `/fuel-stations/${id}`, label: `Station · ${name}` },
      { name },
    ),
  /** The address at the device's position, for the add form's automatic location. */
  addressAt: (latitude: number, longitude: number) =>
    request<ReverseGeocodeResult>({
      method: "POST",
      url: "/geocode/reverse",
      data: { latitude, longitude },
    }),
};
