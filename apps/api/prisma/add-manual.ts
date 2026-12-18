/**
 * Adds or replaces an owner's manual for the assistant (docs/architecture/assistant.md §3): uploads
 * the file to the RAG service's manuals collection, waits until it is searchable, then records which
 * vehicles it covers. An operator tool, run from apps/api:
 *
 *   pnpm manuals:add --file ~/victoris.pdf --make "Maruti Suzuki" --model Victoris --from 2025 \
 *     --title "Maruti Suzuki Victoris owner's manual"
 *
 * Reads DATABASE_URL, RAG_API_URL and RAG_MANUALS_COLLECTION like the API, plus RAG_INGEST_KEY: a
 * RAG key with the collections:write and documents:write scopes (none for a RAG service in local
 * mode). The same --id (default: make, model and first year) replaces the manual's earlier version.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { parseArgs } from "node:util";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client.js";
import { modelWords } from "../src/modules/assistant/manual-match.js";

const POLL_MS = 5000;
const WAIT_MAX_MS = 60 * 60_000;

if (existsSync(".env")) process.loadEnvFile(".env");

const { values } = parseArgs({
  options: {
    file: { type: "string" },
    make: { type: "string" },
    model: { type: "string" },
    title: { type: "string" },
    from: { type: "string" },
    to: { type: "string" },
    id: { type: "string" },
  },
});

function year(value: string | undefined, name: string): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1950 || parsed > 2100) {
    throw new Error(`--${name} must be a year, e.g. 2025`);
  }
  return parsed;
}

async function main() {
  const { file, make, title } = values;
  const model = modelWords(values.model ?? "");
  if (!file || !make?.trim() || !model || !title?.trim()) {
    throw new Error(
      'Usage: pnpm manuals:add --file <pdf> --make "Maruti Suzuki" --model Victoris --title <title> [--from 2025] [--to 2027] [--id <slug>]',
    );
  }
  const yearFrom = year(values.from, "from");
  const yearTo = year(values.to, "to");
  if (yearFrom !== null && yearTo !== null && yearTo < yearFrom) {
    throw new Error("--to comes before --from");
  }
  const externalId =
    values.id ??
    `${make} ${model} ${yearFrom ?? ""}`
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-");

  const base = process.env.RAG_API_URL;
  if (!base) throw new Error("Set RAG_API_URL (the RAG service, e.g. http://localhost:3000)");
  const collection = process.env.RAG_MANUALS_COLLECTION || "manuals";
  const key = process.env.RAG_INGEST_KEY;
  const headers: Record<string, string> = key ? { "x-api-key": key } : {};
  const rag = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(new URL(path, base), {
      ...init,
      headers: { ...headers, ...init.headers },
    });
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: response.status, body };
  };

  // Creating is idempotent (200 when it exists; 409 on older RAG versions).
  const created = await rag("/v1/collections", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: collection, description: "Owner's manuals for AutoMate" }),
  });
  if (created.status >= 300 && created.status !== 409) {
    throw new Error(
      `Creating the collection failed: HTTP ${created.status} ${JSON.stringify(created.body)}`,
    );
  }

  const form = new FormData();
  form.set("file", new Blob([await readFile(file)]), basename(file));
  form.set("title", title.trim());
  const path = `/v1/collections/${collection}/documents/${externalId}`;
  console.log(`Uploading ${basename(file)} as ${collection}/${externalId}…`);
  const upload = await rag(path, { method: "PUT", body: form });
  if (upload.status !== 200 && upload.status !== 202) {
    throw new Error(`Upload failed: HTTP ${upload.status} ${JSON.stringify(upload.body)}`);
  }
  const document = upload.body?.document as { id: string; status: string } | undefined;
  if (!document) throw new Error("The RAG service answered without the document");
  // The same file again is "unchanged" even when its last indexing failed: index it again.
  if (document.status === "failed") {
    console.log("Its last indexing failed; indexing it again…");
    const retry = await rag(`${path}/reprocess`, { method: "POST" });
    if (retry.status >= 300) {
      throw new Error(`Reprocessing failed: HTTP ${retry.status} ${JSON.stringify(retry.body)}`);
    }
  }

  // Questions can be asked once the document is ready (searchable).
  const started = Date.now();
  for (;;) {
    const current = await rag(path);
    const status = current.body?.status as string | undefined;
    if (status === "ready") break;
    if (status === "failed") throw new Error(`Indexing failed: ${String(current.body?.error)}`);
    if (Date.now() - started > WAIT_MAX_MS) throw new Error("Still indexing after an hour");
    console.log(
      `  ${Math.round((Date.now() - started) / 1000)} s: ${status ?? `HTTP ${current.status}`}`,
    );
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    const data = {
      make: make.trim(),
      model,
      yearFrom,
      yearTo,
      title: title.trim(),
      documentId: document.id,
    };
    const manual = await prisma.vehicleManual.upsert({
      where: { externalId },
      create: { ...data, externalId },
      update: data,
    });
    const years = yearFrom || yearTo ? ` (${yearFrom ?? "…"}–${yearTo ?? "…"})` : "";
    console.log(`Ready: "${manual.title}" for ${manual.make} ${model}${years}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
