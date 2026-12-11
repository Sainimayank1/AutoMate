import type {
  CompleteTripPlanValues,
  CreateTripPlanValues,
  Page,
  TripPlan,
  UpdateTripPlanValues,
} from "@automate/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { tripsKeys } from "@/features/trips/hooks/trips-keys";
import { handledByForm, useSyncTrips } from "@/features/trips/hooks/use-trips";
import { type TripPlanListParams, tripsService } from "@/features/trips/services/trips-service";
import { answer, DELETED_ON_DEVICE, keptOnDevice } from "@/lib/offline/save";
import { seedOffline } from "@/lib/offline/seed";

export function useTripPlans(params: TripPlanListParams) {
  return useQuery({
    queryKey: tripsKeys.planList(params),
    queryFn: () => tripsService.plans(params),
    placeholderData: (previous) => previous,
  });
}

export function useTripPlan(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: tripsKeys.plan(id),
    queryFn: () => tripsService.plan(id),
    enabled: !!id,
    ...seedOffline<TripPlan>(queryClient, [...tripsKeys.plans, "list"], id),
    placeholderData: () =>
      queryClient
        .getQueriesData<Page<TripPlan>>({ queryKey: tripsKeys.plans })
        .flatMap(([, page]) => page?.items ?? [])
        .find((plan) => plan.id === id),
  });
}

/** Plans never touch the odometer or money: refreshing the planner is enough. */
function useSyncPlans() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: tripsKeys.plans });
}

export function useCreateTripPlan() {
  const sync = useSyncPlans();
  return useMutation({
    mutationFn: async (values: CreateTripPlanValues) =>
      answer(await tripsService.createPlan(values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync();
      toast.success("Trip planned.");
    },
    onError: handledByForm,
  });
}

export function useUpdateTripPlan(id: string) {
  const sync = useSyncPlans();
  return useMutation({
    mutationFn: async (values: UpdateTripPlanValues) =>
      answer(await tripsService.updatePlan(id, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync();
      toast.success("Plan updated.");
    },
    onError: handledByForm,
  });
}

export function useCancelTripPlan() {
  const sync = useSyncPlans();
  return useMutation({
    mutationFn: ({ id, cancelled }: { id: string; cancelled: boolean }) =>
      tripsService.setPlanCancelled(id, cancelled).then(answer),
    onSuccess: async (saved, { cancelled }) => {
      if (keptOnDevice(saved)) return;
      await sync();
      toast.success(cancelled ? "Plan cancelled." : "Plan restored.");
    },
  });
}

export function useDeleteTripPlan() {
  const queryClient = useQueryClient();
  const sync = useSyncPlans();
  return useMutation({
    mutationFn: async (id: string) => answer(await tripsService.removePlan(id)),
    onSuccess: async (result, id) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({ queryKey: tripsKeys.plan(id) });
      await sync();
      toast.success("Plan deleted.");
    },
  });
}

/** Completing writes a real trip (distance, odometer): refresh everything a trip touches. */
export function useCompleteTripPlan(id: string) {
  const queryClient = useQueryClient();
  const sync = useSyncTrips();
  return useMutation({
    mutationFn: async (values: CompleteTripPlanValues) =>
      answer(await tripsService.completePlan(id, values)),
    onSuccess: async (trip) => {
      if (keptOnDevice(trip)) return;
      queryClient.removeQueries({ queryKey: tripsKeys.plan(id) });
      await sync();
      toast.success("Trip done and added to your history.");
    },
    onError: handledByForm,
  });
}
