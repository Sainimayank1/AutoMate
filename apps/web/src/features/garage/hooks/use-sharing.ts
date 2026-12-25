import type { CreateInvitationValues, MemberRole } from "@automate/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { vehicleKeys } from "@/features/garage/hooks/use-vehicles";
import { sharingService } from "@/features/garage/services/sharing-service";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";

const sharingKeys = {
  all: ["vehicle-sharing"] as const,
  members: (vehicleId: string) => ["vehicle-sharing", vehicleId, "members"] as const,
  invitations: (vehicleId: string) => ["vehicle-sharing", vehicleId, "invitations"] as const,
  contributors: (vehicleId: string) => ["vehicle-sharing", vehicleId, "contributors"] as const,
  activity: (vehicleId: string, page: number) =>
    ["vehicle-sharing", vehicleId, "activity", page] as const,
  mine: ["vehicle-sharing", "mine"] as const,
};

export const useMembers = (vehicleId: string, enabled = true) =>
  useQuery({
    queryKey: sharingKeys.members(vehicleId),
    queryFn: () => sharingService.members(vehicleId),
    enabled,
  });

export const useVehicleInvitations = (vehicleId: string, enabled: boolean) =>
  useQuery({
    queryKey: sharingKeys.invitations(vehicleId),
    queryFn: () => sharingService.invitations(vehicleId),
    enabled,
  });

export const useVehicleActivity = (vehicleId: string, page: number) =>
  useQuery({
    queryKey: sharingKeys.activity(vehicleId, page),
    queryFn: () => sharingService.activity(vehicleId, page),
    // Any write on the vehicle adds to it.
    staleTime: 0,
  });

export const useMyInvitations = () =>
  useQuery({ queryKey: sharingKeys.mine, queryFn: sharingService.mine });

/** Names by user id, for "Added by". Asked for only when a record needs one. */
export function useContributors(vehicleId: string, enabled: boolean) {
  const query = useQuery({
    queryKey: sharingKeys.contributors(vehicleId),
    queryFn: () => sharingService.contributors(vehicleId),
    enabled,
  });
  return new Map((query.data ?? []).map(({ userId, name }) => [userId, name]));
}

/** Members and roles show on the vehicle too (counts, your own role). */
function useSyncSharing() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: sharingKeys.all }),
      queryClient.invalidateQueries({ queryKey: vehicleKeys.all }),
    ]);
}

export function useInvite(vehicleId: string) {
  const sync = useSyncSharing();
  return useMutation({
    mutationFn: (values: CreateInvitationValues) => sharingService.invite(vehicleId, values),
    onSuccess: sync,
    onError: () => {}, // by its field in the dialog
  });
}

/** Resend or revoke one you sent (or may manage). */
export function useManageInvitation() {
  const sync = useSyncSharing();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "resend" | "revoke" }) =>
      sharingService.act(id, action),
    onSuccess: sync,
  });
}

/** Joining brings a whole vehicle in: everything is refetched. */
export function useAnswerInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "accept" | "reject" }) =>
      sharingService.act(id, action),
    onSuccess: () => queryClient.invalidateQueries(),
    onError: () => {}, // on the card
  });
}

export function useSetMemberRole(vehicleId: string) {
  const sync = useSyncSharing();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: MemberRole }) =>
      sharingService.setRole(vehicleId, userId, role),
    onSettled: sync,
  });
}

export function useRemoveMember(vehicleId: string) {
  const sync = useSyncSharing();
  return useMutation({
    mutationFn: (userId: string) => sharingService.remove(vehicleId, userId),
    onSuccess: sync,
  });
}

/** Leaving takes the vehicle, and everything kept about it on this device, away. */
export function useLeaveVehicle(vehicleId: string) {
  const queryClient = useQueryClient();
  const { activeVehicle, setActiveVehicleId } = useActiveVehicle();
  return useMutation({
    mutationFn: (userId: string) => sharingService.remove(vehicleId, userId),
    onSuccess: async () => {
      if (activeVehicle?.id === vehicleId) setActiveVehicleId(null);
      queryClient.removeQueries({
        predicate: ({ queryKey }) => JSON.stringify(queryKey).includes(vehicleId),
      });
      await queryClient.invalidateQueries();
    },
  });
}
