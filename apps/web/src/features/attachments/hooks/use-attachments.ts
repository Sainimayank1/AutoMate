import type { AttachmentOwner } from "@automate/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { attachmentsService } from "@/features/attachments/services/attachments-service";
import { isNoAnswer } from "@/lib/api-error";
import {
  answer,
  DELETED_ON_DEVICE,
  FILE_ON_DEVICE,
  keptOnDevice,
  queueingAs,
  queueUpload,
} from "@/lib/offline/save";

export const attachmentKeys = {
  list: (owner: AttachmentOwner, ownerId: string) => ["attachments", owner, ownerId] as const,
};

export function useAttachments(owner: AttachmentOwner, ownerId: string | undefined) {
  return useQuery({
    queryKey: attachmentKeys.list(owner, ownerId ?? ""),
    queryFn: () => attachmentsService.list(owner, ownerId!),
    enabled: !!ownerId,
  });
}

/** The panel shows upload and removal errors on the file itself. */
export function useAttachmentMutations(owner: AttachmentOwner, ownerId: string) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: attachmentKeys.list(owner, ownerId) });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      try {
        return await attachmentsService.upload(owner, ownerId, file);
      } catch (error) {
        // No answer: kept on this device and uploaded once back online (offline.md §8).
        if (!isNoAnswer(error) || !queueingAs()) throw error;
        await queueUpload({ kind: "attachment", owner, ownerId }, file);
        return null;
      }
    },
    onSuccess: (saved) => (keptOnDevice(saved, FILE_ON_DEVICE) ? undefined : refresh()),
    onError: () => {},
  });
  const remove = useMutation({
    mutationFn: async (id: string) => answer(await attachmentsService.remove(id)),
    onSuccess: (result) => (keptOnDevice(result, DELETED_ON_DEVICE) ? undefined : refresh()),
    onError: () => {},
  });
  return { upload, remove };
}
