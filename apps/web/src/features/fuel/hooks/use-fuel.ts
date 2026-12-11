import type {
  CreateFuelEntryValues,
  FuelEntry,
  FuelStationLinkValues,
  Page,
  StationSort,
  UpdateFuelEntryValues,
} from "@automate/shared";
import { fuelEntryListQuerySchema, matchesFuelEntry, pageOf } from "@automate/shared";
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";

import { dashboardKeys } from "@/features/dashboard/hooks/use-dashboard";
import { expenseKeys } from "@/features/expenses/hooks/use-expenses";
import {
  type FuelListParams,
  type FuelLocationParams,
  fuelService,
} from "@/features/fuel/services/fuel-service";
import { vehicleKeys } from "@/features/garage/hooks/use-vehicles";
import { maintenanceKeys } from "@/features/maintenance/hooks/maintenance-keys";
import { answerFrom, offlineCopyQuery } from "@/lib/offline/local-lists";
import { answer, DELETED_ON_DEVICE, keptOnDevice } from "@/lib/offline/save";
import { seedOffline } from "@/lib/offline/seed";
import { useActiveVehicleStore } from "@/stores/vehicle-store";

export const fuelKeys = {
  vehicle: (vehicleId: string) => ["fuel", vehicleId] as const,
  lists: (vehicleId: string) => ["fuel", vehicleId, "list"] as const,
  list: (vehicleId: string, params: FuelListParams) => ["fuel", vehicleId, "list", params] as const,
  summary: (vehicleId: string) => ["fuel", vehicleId, "summary"] as const,
  detail: (vehicleId: string, id: string) => ["fuel", vehicleId, "detail", id] as const,
  /** Every vehicle's: not under one vehicle's key. */
  locations: ["fuel-locations"] as const,
  locationList: (params: FuelLocationParams) => ["fuel-locations", params] as const,
  candidates: (id: string, openStreetMap: boolean) =>
    ["fuel-station-candidates", id, openStreetMap] as const,
  /** Every station's page: any fill-up write may change its figures. */
  stations: ["fuel-stations"] as const,
  ranking: (params: FuelLocationParams & { sort: StationSort; page: number }) =>
    ["fuel-stations", "list", params] as const,
  stationsSummary: (params: FuelLocationParams) => ["fuel-stations", "summary", params] as const,
  station: (id: string, params: FuelLocationParams) => ["fuel-stations", id, params] as const,
  stationFillUps: (id: string, params: FuelLocationParams & { page: number }) =>
    ["fuel-stations", id, "fill-ups", params] as const,
};

/** One page of your stations, ranked (the map's filters). */
export function useStationRanking(
  params: FuelLocationParams & { sort: StationSort; page: number },
  enabled = true,
) {
  return useQuery({
    queryKey: fuelKeys.ranking(params),
    queryFn: () => fuelService.stations(params),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Your stations together, and how many fill-ups have one (the map's filters). */
export function useStationsSummary(params: FuelLocationParams, enabled = true) {
  return useQuery({
    queryKey: fuelKeys.stationsSummary(params),
    queryFn: () => fuelService.stationsSummary(params),
    enabled,
  });
}

/** A station of yours with its figures (the map's filters). */
export function useFuelStation(id: string, params: FuelLocationParams) {
  return useQuery({
    queryKey: fuelKeys.station(id, params),
    queryFn: () => fuelService.station(id, params),
    placeholderData: keepPreviousData,
  });
}

/** One page of a station's fill-ups, newest first. */
export function useStationFillUps(id: string, params: FuelLocationParams & { page: number }) {
  return useQuery({
    queryKey: fuelKeys.stationFillUps(id, params),
    queryFn: () => fuelService.stationFillUps(id, params),
  });
}

/** Renames a station; its fill-ups (any vehicle's) and their expenses take the name. */
export function useRenameStation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => answer(await fuelService.renameStation(id, name)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await Promise.all(
        [
          ["fuel"],
          fuelKeys.locations,
          fuelKeys.stations,
          ["fuel-station-candidates"],
          expenseKeys.all,
          dashboardKeys.all,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      toast.success("Station renamed.");
    },
  });
}

/**
 * Stations near a fill-up: the user's own (no provider call) and, once they ask, OpenStreetMap's.
 * Never retried: a provider refusal shouldn't turn into more calls.
 */
export function useStationCandidates(
  fill: { vehicleId: string; id: string },
  openStreetMap: boolean,
  enabled: boolean,
) {
  return useQuery({
    queryKey: fuelKeys.candidates(fill.id, openStreetMap),
    queryFn: () => fuelService.stationCandidates(fill.vehicleId, fill.id, openStreetMap),
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/** Located fill-ups for the map; waits for `enabled` (the garage, which sets the default vehicle). */
export function useFuelLocations(params: FuelLocationParams, enabled = true) {
  return useQuery({
    queryKey: fuelKeys.locationList(params),
    queryFn: () => fuelService.locations(params),
    enabled,
  });
}

/**
 * One page of a vehicle's fill-ups, newest first (page 1 by default). `vehicleId` may be empty
 * while the garage loads. Paging or filtering keeps the last page on screen until the next one
 * arrives, but never shows another vehicle's.
 */
/** Every fill-up of the vehicle's, kept for filtering offline (warm-up). */
export const fuelCopyQuery = (vehicleId: string) =>
  offlineCopyQuery(["fuel", vehicleId], (page) => fuelService.list(vehicleId, page));

export const fuelEntriesQuery = (vehicleId: string, params: FuelListParams = {}) =>
  queryOptions({
    queryKey: fuelKeys.list(vehicleId, params),
    queryFn: () => fuelService.list(vehicleId, params),
    meta: {
      offline: answerFrom(fuelCopyQuery(vehicleId), (rows) => {
        const query = fuelEntryListQuerySchema.parse(params);
        return pageOf(
          rows.filter((entry) => matchesFuelEntry(entry, query)),
          query,
        );
      }),
    },
  });

export function useFuelEntries(vehicleId: string | undefined, params: FuelListParams = {}) {
  return useQuery({
    ...fuelEntriesQuery(vehicleId ?? "", params),
    enabled: !!vehicleId,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === vehicleId ? previous : undefined,
  });
}

export const fuelSummaryQuery = (vehicleId: string) =>
  queryOptions({
    queryKey: fuelKeys.summary(vehicleId),
    queryFn: () => fuelService.summary(vehicleId),
  });

export function useFuelSummary(vehicleId: string | undefined) {
  return useQuery({ ...fuelSummaryQuery(vehicleId ?? ""), enabled: !!vehicleId });
}

export function useFuelEntry(vehicleId: string, id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: fuelKeys.detail(vehicleId, id),
    queryFn: () => fuelService.get(vehicleId, id),
    ...seedOffline<FuelEntry>(queryClient, fuelKeys.lists(vehicleId), id),
    // Instant when coming from the history list.
    placeholderData: () =>
      queryClient
        .getQueriesData<Page<FuelEntry>>({ queryKey: fuelKeys.lists(vehicleId) })
        .flatMap(([, page]) => page?.items ?? [])
        .find((entry) => entry.id === id),
  });
}

/**
 * After any write: one entry changes the mileage of its neighbours and the summary, may raise
 * the vehicle's odometer, and is also an expense (created, updated or deleted with it), so
 * refetch the vehicle's fuel data, the vehicles and every expense view.
 */
function useSyncFuel() {
  const queryClient = useQueryClient();
  return (vehicleId: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: fuelKeys.vehicle(vehicleId) }),
      queryClient.invalidateQueries({ queryKey: fuelKeys.locations }),
      queryClient.invalidateQueries({ queryKey: fuelKeys.stations }),
      queryClient.invalidateQueries({ queryKey: vehicleKeys.all }),
      queryClient.invalidateQueries({ queryKey: expenseKeys.all }),
      queryClient.invalidateQueries({ queryKey: expenseKeys.categories }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      // A fill-up can raise the odometer, which moves maintenance due by distance.
      queryClient.invalidateQueries({ queryKey: maintenanceKeys.all }),
    ]);
}

// The form shows errors inline (applyServerErrors), so these opt out of the global error toast.
const handledByForm = () => {};

export function useCreateFuelEntry() {
  const sync = useSyncFuel();
  return useMutation({
    mutationFn: async ({
      vehicleId,
      values,
    }: {
      vehicleId: string;
      values: CreateFuelEntryValues;
    }) => answer(await fuelService.create(vehicleId, values)),
    onSuccess: async (entry, { vehicleId }) => {
      // The fuel page shows the active vehicle: make it the one just logged.
      useActiveVehicleStore.getState().setActiveVehicleId(vehicleId);
      if (keptOnDevice(entry)) return;
      await sync(vehicleId);
      toast.success("Fill-up saved.");
    },
    onError: handledByForm,
  });
}

export function useUpdateFuelEntry(vehicleId: string, id: string) {
  const sync = useSyncFuel();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: UpdateFuelEntryValues) =>
      answer(
        await fuelService.update(
          vehicleId,
          id,
          values,
          queryClient.getQueryData<FuelEntry>(fuelKeys.detail(vehicleId, id)),
        ),
      ),
    onSuccess: async (entry) => {
      if (keptOnDevice(entry)) return;
      await sync(vehicleId);
      toast.success("Fill-up updated.");
    },
    onError: handledByForm,
  });
}

/** Links the chosen station (null removes the link); the fill-up's name and expense follow. */
export function useSetFuelStation() {
  const sync = useSyncFuel();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      fill,
      link,
    }: {
      fill: { vehicleId: string; id: string };
      link: FuelStationLinkValues | null;
    }) =>
      link
        ? fuelService.setStation(fill.vehicleId, fill.id, link)
        : fuelService.removeStation(fill.vehicleId, fill.id).then(answer),
    onSuccess: async (entry, { link }) => {
      if (keptOnDevice(entry, DELETED_ON_DEVICE)) return;
      // A new station shows up among the candidates of nearby fill-ups.
      await Promise.all([
        sync(entry.vehicleId),
        queryClient.invalidateQueries({ queryKey: ["fuel-station-candidates"] }),
      ]);
      toast.success(
        link ? `Linked to ${entry.stationName}.` : "Station removed from this fill-up.",
      );
    },
  });
}

export function useDeleteFuelEntry() {
  const queryClient = useQueryClient();
  const sync = useSyncFuel();
  return useMutation({
    mutationFn: async (entry: FuelEntry) => answer(await fuelService.remove(entry)),
    onSuccess: async (result, entry) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({ queryKey: fuelKeys.detail(entry.vehicleId, entry.id) });
      await sync(entry.vehicleId);
      toast.success("Fill-up deleted.");
    },
  });
}
