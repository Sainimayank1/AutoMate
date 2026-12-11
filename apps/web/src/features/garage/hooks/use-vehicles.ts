import type { CreateVehicleValues, UpdateVehicleValues, Vehicle } from "@automate/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { attachmentsService } from "@/features/attachments/services/attachments-service";
import { dashboardKeys } from "@/features/dashboard/hooks/use-dashboard";
import { vehicleName } from "@/features/garage/constants";
import { vehicleService } from "@/features/garage/services/vehicle-service";
import { maintenanceKeys } from "@/features/maintenance/hooks/maintenance-keys";
import { answer, DELETED_ON_DEVICE, keptOnDevice } from "@/lib/offline/save";
import { seedOffline } from "@/lib/offline/seed";
import { useActiveVehicleStore } from "@/stores/vehicle-store";

export const vehicleKeys = {
  all: ["vehicles"] as const,
  list: (archived: boolean) => ["vehicles", "list", { archived }] as const,
  detail: (id: string) => ["vehicles", "detail", id] as const,
};

export const vehiclesQuery = (archived: boolean) =>
  queryOptions({
    queryKey: vehicleKeys.list(archived),
    queryFn: () => vehicleService.list({ archived }),
  });

/** Vehicles in use (default) or the archived ones. */
export function useVehicles({ archived = false }: { archived?: boolean } = {}) {
  return useQuery(vehiclesQuery(archived));
}

export function useVehicle(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: vehicleKeys.detail(id),
    queryFn: () => vehicleService.get(id),
    ...seedOffline<Vehicle>(queryClient, ["vehicles", "list"], id),
    // Show the card's data instantly when coming from the garage list.
    placeholderData: () =>
      [false, true]
        .flatMap(
          (archived) => queryClient.getQueryData<Vehicle[]>(vehicleKeys.list(archived)) ?? [],
        )
        .find((vehicle) => vehicle.id === id),
  });
}

/** After any write: store the fresh vehicle and refetch the lists (counts, filters, archive state). */
function useSyncVehicle() {
  const queryClient = useQueryClient();
  return (vehicle: Vehicle) => {
    queryClient.setQueryData(vehicleKeys.detail(vehicle.id), vehicle);
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
    // The odometer sets maintenance due by distance.
    void queryClient.invalidateQueries({ queryKey: maintenanceKeys.all });
    return queryClient.invalidateQueries({ queryKey: ["vehicles", "list"] });
  };
}

// The forms show errors inline (applyServerErrors), so these opt out of the global error toast.
const handledByForm = () => {};

export function useCreateVehicle() {
  const sync = useSyncVehicle();
  return useMutation({
    mutationFn: async (values: CreateVehicleValues) => answer(await vehicleService.create(values)),
    onSuccess: async (vehicle) => {
      if (keptOnDevice(vehicle)) return;
      // Skill rule: a newly added vehicle becomes the active one.
      useActiveVehicleStore.getState().setActiveVehicleId(vehicle.id);
      await sync(vehicle);
      toast.success(`${vehicleName(vehicle)} added to your garage.`);
    },
    onError: handledByForm,
  });
}

export function useUpdateVehicle(id: string) {
  const sync = useSyncVehicle();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: UpdateVehicleValues) =>
      answer(
        await vehicleService.update(
          id,
          values,
          queryClient.getQueryData<Vehicle>(vehicleKeys.detail(id)),
        ),
      ),
    onSuccess: async (vehicle) => {
      if (keptOnDevice(vehicle)) return;
      await sync(vehicle);
      toast.success("Vehicle updated.");
    },
    onError: handledByForm,
  });
}

export function useArchiveVehicle() {
  const sync = useSyncVehicle();
  return useMutation({
    mutationFn: async (vehicle: Vehicle) => answer(await vehicleService.archive(vehicle)),
    onSuccess: async (vehicle) => {
      if (keptOnDevice(vehicle)) return;
      await sync(vehicle);
      toast.success(`${vehicleName(vehicle)} archived. Its records are kept.`);
    },
  });
}

export function useRestoreVehicle() {
  const sync = useSyncVehicle();
  return useMutation({
    mutationFn: async (id: string) => answer(await vehicleService.restore(id)),
    onSuccess: async (vehicle) => {
      if (keptOnDevice(vehicle)) return;
      await sync(vehicle);
      toast.success(`${vehicleName(vehicle)} restored.`);
    },
  });
}

export function useDeleteVehicle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vehicle: Vehicle) => answer(await vehicleService.remove(vehicle)),
    onSuccess: async (result, vehicle) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({ queryKey: vehicleKeys.detail(vehicle.id) });
      queryClient.removeQueries({ queryKey: dashboardKeys.all });
      queryClient.removeQueries({ queryKey: maintenanceKeys.vehicle(vehicle.id) });
      await queryClient.invalidateQueries({ queryKey: ["vehicles", "list"] });
      toast.success(`${vehicleName(vehicle)} deleted.`);
    },
  });
}

/**
 * The vehicle's photo (an attachment owned by the vehicle): a new one replaces the old. Every
 * place the vehicle shows refreshes; failures get the app's error toast.
 */
export function useVehiclePhoto(vehicleId: string) {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: vehicleKeys.all }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
    ]);
  return {
    upload: useMutation({
      mutationFn: (file: File) => attachmentsService.upload("vehicle", vehicleId, file),
      onSuccess: async () => {
        await refresh();
        toast.success("Photo saved.");
      },
    }),
    remove: useMutation({
      mutationFn: async (photoId: string) => answer(await attachmentsService.remove(photoId)),
      onSuccess: async (result) => {
        if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
        await refresh();
        toast.success("Photo removed.");
      },
    }),
  };
}
