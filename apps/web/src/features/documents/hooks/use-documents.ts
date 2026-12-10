import type {
  CreateDocumentValues,
  DocumentListQuery,
  UpdateDocumentValues,
  VehicleDocument,
} from "@automate/shared";
import { documentListQuerySchema, filterDocuments, pageOf } from "@automate/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { documentsService } from "@/features/documents/services/documents-service";
import { answerFrom, offlineCopyQuery } from "@/lib/offline/local-lists";
import {
  answer,
  DELETED_ON_DEVICE,
  keptOnDevice,
  type Saved,
  SAVED_ON_DEVICE,
} from "@/lib/offline/save";
import { seedOffline } from "@/lib/offline/seed";
import { accountToday } from "@/utils/account-time";

export const documentKeys = {
  all: ["documents"] as const,
  list: (params: Partial<DocumentListQuery>) => ["documents", "list", params] as const,
  summary: (vehicleId: string | undefined) => ["documents", "summary", vehicleId ?? "all"] as const,
  detail: (id: string) => ["documents", "detail", id] as const,
};

/** Every document of the account's, kept for filtering offline (warm-up). */
export const documentsCopyQuery = () =>
  offlineCopyQuery(["documents"], (page) => documentsService.list(page));

export function useDocuments(params: Partial<DocumentListQuery>, enabled = true) {
  return useQuery({
    queryKey: documentKeys.list(params),
    queryFn: () => documentsService.list(params),
    meta: {
      offline: answerFrom(documentsCopyQuery(), (rows) => {
        const query = documentListQuerySchema.parse(params);
        return pageOf(filterDocuments(rows, query, accountToday()), query);
      }),
    },
    placeholderData: (previous) => previous,
    enabled,
  });
}

/** `undefined`: every vehicle's, as the vault shows first (and the warm-up keeps). */
export const documentSummaryQuery = (vehicleId: string | undefined) =>
  queryOptions({
    queryKey: documentKeys.summary(vehicleId),
    queryFn: () => documentsService.summary(vehicleId),
  });

export function useDocumentSummary(vehicleId: string | undefined, enabled = true) {
  return useQuery({ ...documentSummaryQuery(vehicleId), enabled });
}

export function useDocument(id: string | undefined) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: documentKeys.detail(id!),
    queryFn: () => documentsService.get(id!),
    enabled: !!id,
    ...seedOffline<VehicleDocument>(queryClient, ["documents", "list"], id ?? ""),
  });
}

/** Documents feed the dashboard (expiries, status), so a write refreshes it too. */
function useDocumentWrite<TArgs, TResult>(
  run: (args: TArgs) => Promise<Saved<TResult>>,
  done: string,
  form = false,
  queued = SAVED_ON_DEVICE,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (args: TArgs) => answer(await run(args)),
    onSuccess: async (result) => {
      if (keptOnDevice(result, queued)) return;
      await Promise.all([
        client.invalidateQueries({ queryKey: documentKeys.all }),
        client.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      toast.success(done);
    },
    // Forms show their errors inline.
    ...(form ? { onError: () => {} } : {}),
  });
}

export const useCreateDocument = () =>
  useDocumentWrite(
    (values: CreateDocumentValues) => documentsService.create(values),
    "Document saved.",
    true,
  );

export const useUpdateDocument = (id: string) => {
  const client = useQueryClient();
  return useDocumentWrite(
    (values: UpdateDocumentValues) =>
      documentsService.update(
        id,
        values,
        client.getQueryData<VehicleDocument>(documentKeys.detail(id)),
      ),
    "Document updated.",
    true,
  );
};

export const useDeleteDocument = () =>
  useDocumentWrite(
    (document: VehicleDocument) => documentsService.remove(document),
    "Document deleted.",
    false,
    DELETED_ON_DEVICE,
  );

/** One file to storage and back confirmed; the form shows the error by the file. */
export const useUploadFile = () =>
  useMutation({ mutationFn: (file: File) => documentsService.upload(file), onError: () => {} });

/** A short-lived link to show a file; refreshed before it expires (links last 5 minutes). */
export function useFileLink(documentId: string, fileId: string) {
  return useQuery({
    queryKey: ["documents", "link", documentId, fileId] as const,
    queryFn: () => documentsService.fileLink(documentId, fileId),
    staleTime: 4 * 60 * 1000,
    refetchInterval: 4 * 60 * 1000,
  });
}

/** Opens a file in a new tab through a short-lived link. */
export function useOpenFile() {
  return useMutation({
    mutationFn: async ({ documentId, fileId }: { documentId: string; fileId: string }) => {
      // Opened before the await, so popup blockers see the click.
      const tab = window.open("", "_blank");
      const link = await documentsService.fileLink(documentId, fileId);
      if (tab) tab.location.href = link.url;
      else window.location.assign(link.url);
    },
  });
}
