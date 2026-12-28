import {
  checkDocument,
  documentFieldsSchema,
  documentListQuerySchema,
  documentSummaryQuerySchema,
} from "@automate/shared";
import { z } from "zod";

import { DocumentsController } from "@/modules/documents/documents.controller";

import {
  asDate,
  type CallRoute,
  createId,
  defineTool,
  expectedUpdatedAt,
  recordId,
} from "../server/mcp-tool";

const id = recordId("document");
/** Nothing here attaches a file or removes one from its document. */
const fields = documentFieldsSchema.omit({ fileIds: true });

const getDocument = (document: string, call: CallRoute) =>
  call(DocumentsController, "get", { params: { id: document } }, (documents, owner) =>
    documents.get(owner, document),
  );

export const documentTools = [
  defineTool({
    name: "list_vehicle_documents",
    title: "List documents",
    description:
      "Documents (insurance, PUC, registration…) with their expiry, filtered by vehicle, type or state. Details only: open_document_file opens a file.",
    scope: "automate.documents.read",
    kind: "read",
    input: documentListQuerySchema,
    run: (query, call) =>
      call(DocumentsController, "list", { query }, (documents, owner) =>
        documents.list(owner, query),
      ),
  }),
  defineTool({
    name: "get_document_metadata",
    title: "One document",
    description: "One document's details: number, issuer, dates, notes and the names of its files.",
    scope: "automate.documents.read",
    kind: "read",
    input: z.object({ id }),
    run: ({ id: document }, call) => getDocument(document, call),
  }),
  defineTool({
    name: "get_document_expiry",
    title: "Document expiry summary",
    description: "How many documents are valid, expiring and expired, for one vehicle or all.",
    scope: "automate.documents.read",
    kind: "read",
    input: documentSummaryQuerySchema,
    run: (query, call) =>
      call(DocumentsController, "summary", { query }, (documents, owner) =>
        documents.summary(owner, query),
      ),
  }),
  defineTool({
    name: "create_document_metadata",
    title: "Add a document",
    description:
      "Add a document's details. Its file is attached in AutoMate. Set document.id to a new UUID and send the same one when retrying.",
    scope: "automate.documents.write",
    kind: "create",
    input: z.object({
      document: fields.extend({ id: createId }).strict().superRefine(checkDocument),
    }),
    run: ({ document }, call) => {
      const body = { ...document, fileIds: [] };
      return call(DocumentsController, "create", { body }, (documents, owner) =>
        documents.create(owner, body),
      );
    },
  }),
  defineTool({
    name: "update_document_metadata",
    title: "Change a document",
    description: "Change a document's details. Send only the fields that change; null clears one.",
    scope: "automate.documents.write",
    kind: "update",
    input: z.object({
      id,
      // Without the default, which would reset the reminders of a change that doesn't name them.
      changes: fields
        .extend({ reminderDays: fields.shape.reminderDays.unwrap() })
        .partial()
        .strict(),
      expectedUpdatedAt,
    }),
    run: ({ id: document, changes, expectedUpdatedAt: seen }, call) =>
      call(
        DocumentsController,
        "update",
        { params: { id: document }, body: changes },
        // A change may leave the files out, which keeps them; the DTO's type has them filled in.
        (documents, owner) => documents.update(owner, document, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "open_document_file",
    title: "Open a document's file",
    description:
      "A link to view or download one of a document's files. It works for 5 minutes for anyone who has it: give it only to the person who asked. File ids are in get_document_metadata.",
    scope: "automate.documents.files",
    kind: "read",
    input: z.object({ id, fileId: recordId("file") }),
    run: async ({ id: document, fileId }, call) => {
      const { url, expiresAt } = await call(
        DocumentsController,
        "fileLink",
        { params: { id: document, fileId } },
        (documents, owner) => documents.fileLink(owner, document, fileId, {}),
      );
      // Not `url`: the executor drops that from every answer, so no other tool gives a link away.
      return { link: url, expiresAt };
    },
  }),
  defineTool({
    name: "delete_document",
    title: "Delete a document",
    description: "Delete a document and its files for good, after the person confirms.",
    scope: "automate.documents.write",
    kind: "delete",
    input: z.object({ id, expectedUpdatedAt }),
    confirm: async ({ id: document }, call) => {
      const { name, files } = await getDocument(document, call);
      const names = files.map((file) => file.fileName).join(", ");
      return `Delete the document "${name}"${names && ` and its files (${names})`} for good?`;
    },
    run: ({ id: document, expectedUpdatedAt: seen }, call) =>
      call(DocumentsController, "remove", { params: { id: document } }, (documents, owner) =>
        documents.remove(owner, document, asDate(seen)),
      ),
  }),
];
