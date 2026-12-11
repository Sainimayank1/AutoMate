import type {
  CreateDocumentValues,
  CreateUploadValues,
  DocumentFile,
  DocumentListQuery,
  DocumentSummary,
  FileLink,
  UpdateDocumentValues,
  UploadSlot,
  VehicleDocument,
} from "@automate/shared";
import { updateDocumentSchema } from "@automate/shared";

import { request, requestPage } from "@/lib/api-client";
import { editable, saveCreate, saveDelete, saveEdit } from "@/lib/offline/save";
import { shrinkImage } from "@/utils/image";

/** How a queued document is listed in "Waiting to sync". */
const paper = (
  name: string | undefined,
  vehicleId: string | null | undefined,
  url = "/documents",
) => ({
  entity: "document",
  url,
  label: name ?? "Document",
  refs: vehicleId ? [vehicleId] : [],
});

/** Documents and their files (M6). Files go straight to storage; the API only signs the way. */
export const documentsService = {
  list: (params: Partial<DocumentListQuery>) =>
    requestPage<VehicleDocument>({ url: "/documents", params }),
  summary: (vehicleId: string | undefined) =>
    request<DocumentSummary>({ url: "/documents/summary", params: { vehicleId } }),
  get: (id: string) => request<VehicleDocument>({ url: `/documents/${id}` }),
  /** These three wait on the device when the API doesn't answer (offline.md §7); files don't. */
  create: (values: CreateDocumentValues) =>
    saveCreate<VehicleDocument>(paper(values.name, values.vehicleId), values),
  /** `seen`: the document as the page loaded it. */
  update: (id: string, values: UpdateDocumentValues, seen?: VehicleDocument) =>
    saveEdit<VehicleDocument>(
      {
        ...paper(
          values.name ?? seen?.name,
          values.vehicleId ?? seen?.vehicleId,
          `/documents/${id}`,
        ),
        id,
      },
      values,
      seen,
    ),
  remove: (seen: VehicleDocument) =>
    saveDelete(
      { ...paper(seen.name, seen.vehicleId, `/documents/${seen.id}`), id: seen.id },
      seen,
      editable(updateDocumentSchema),
    ),
  /** Restoring a backup: online only, like the rest of a restore. */
  attachFiles: (id: string, fileIds: string[]) =>
    request<VehicleDocument>({ method: "PATCH", url: `/documents/${id}`, data: { fileIds } }),
  fileLink: (id: string, fileId: string) =>
    request<FileLink>({ url: `/documents/${id}/files/${fileId}/link` }),

  /** Announce, PUT straight to storage (no API credentials go there), confirm. */
  async upload(original: File): Promise<DocumentFile> {
    const file = await shrinkImage(original);
    const announced: CreateUploadValues = {
      fileName: file.name,
      contentType: file.type as CreateUploadValues["contentType"],
      size: file.size,
    };
    const slot = await request<UploadSlot>({
      method: "POST",
      url: "/documents/uploads",
      data: announced,
    });
    const put = await fetch(slot.url, { method: "PUT", headers: slot.headers, body: file });
    if (!put.ok) throw new Error("The upload didn't go through. Try again.");
    return request<DocumentFile>({
      method: "POST",
      url: `/documents/uploads/${slot.fileId}/confirm`,
    });
  },
};
