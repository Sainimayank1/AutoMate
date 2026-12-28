import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { connectedAppsService } from "@/features/settings/services/connected-apps-service";

const APPS = ["settings", "connected-apps"] as const;

export const useConnectedAppsConfig = () =>
  useQuery({ queryKey: [...APPS, "config"], queryFn: connectedAppsService.config });

export const useConnectedApps = (page: number) =>
  useQuery({
    queryKey: [...APPS, page],
    queryFn: () => connectedAppsService.list({ page, pageSize: 10 }),
    placeholderData: (previous) => previous,
  });

export function useDisconnectApp() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: connectedAppsService.disconnect,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: APPS });
      toast.success("Access removed.");
    },
  });
}

export function useCreateCredential() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: connectedAppsService.createCredential,
    // The answer holds the secret: gone as soon as the dialog lets go of it.
    gcTime: 0,
    onSuccess: () => client.invalidateQueries({ queryKey: APPS }),
  });
}
