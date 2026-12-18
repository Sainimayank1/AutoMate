# Assistant (M9): design

Questions about a vehicle, answered from its owner's manual, with the pages the answer came from. Product scope: [MODULES.md M9](../MODULES.md#module-9--assistant-owners-manual). The search and the answer are done by a separate service, the **RAG service** ([github.com/Sainimayank1/rag](https://github.com/Sainimayank1/rag)); AutoMate keeps the catalogue of manuals, checks ownership and shows the answer.

## 1. Decisions

- **Answers come from the manual only.** The RAG service finds the manual's passages that match the question (hybrid search: meaning plus exact words such as a warning light's name) and has its LLM answer from those passages alone, citing them as [1], [2]. When the passages don't hold the answer, it says so instead of guessing. No general chat and no advice beyond the manual.
- **Manuals are reference data, one per model.** An operator adds each manual once (`pnpm manuals:add`, §3) and every owner of that model uses it. Users don't upload manuals: a 35 MB, 800-page PDF takes minutes of CPU to index, more than a free host's request allows.
- **Off unless configured.** Without `RAG_API_URL` the assistant page says it isn't set up and nothing else changes. The rest of AutoMate never depends on the RAG service.
- **Server to server.** The browser talks only to AutoMate's API. The API calls the RAG service with a key scoped to `query`, which never reaches the browser.
- **Nothing is stored.** Questions and answers live in the page for the visit; they aren't saved or logged (questions can be personal). Failures log the HTTP status only.
- **Labelled as AI.** Each answer carries an "AI answer" label and its sources, and the page tells people to check safety matters with a workshop (design skill: AI advice is always kept apart from recorded data).

## 2. Matching a vehicle to its manual

`vehicle_manuals` rows (`VehicleManual`, migration `add_vehicle_manuals`) hold the make, the model's lower-case words, an optional range of model years, the title, and where the manual lives in the RAG service (`externalId`, and `documentId`, which limits the search to that one document).

A vehicle matches a manual (`manual-match.ts`, tested) when:

- the make is the same, ignoring case (the garage's manufacturer picker gives one spelling per make);
- the vehicle's model words start with the manual's words: "victoris" covers "Victoris", "Victoris ZXi+" and "victoris zxi (o)", but not "Vic";
- its manufacturing year is in the manual's range (open ends allowed).

The most specific model wins, then the newest range.

## 3. Adding a manual (operators)

From `apps/api`, with `DATABASE_URL` and `RAG_API_URL` set (and `RAG_INGEST_KEY` when the RAG service uses keys):

```bash
pnpm manuals:add --file ~/manuals/victoris.pdf --make "Maruti Suzuki" --model Victoris --from 2025 \
  --title "Maruti Suzuki Victoris owner's manual"
```

The script creates the `manuals` collection if needed, uploads the file under an `externalId` (default: make, model and first year, e.g. `maruti-suzuki-victoris-2025`; pass `--id` to choose one), waits until the RAG service has indexed it, then adds or updates the `vehicle_manuals` row. Running it again with the same id replaces the manual (a new version in the RAG service); the same file is left as it is, and one whose indexing failed is indexed again. The Victoris manual (777 pages, 34.7 MB) indexed in about five minutes on an 8-core CPU; the RAG service's `MAX_UPLOAD_BYTES` (25 MiB by default) must allow the file.

shortcut: there is no command to remove a manual; delete its `vehicle_manuals` row (Prisma Studio) and its RAG document. Add one when manuals are managed often.

## 4. API

| Route                                           | What it does                                                                                                                                                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /vehicles/:vehicleId/assistant`            | `{ configured, manual }`: whether the server has the assistant and which manual covers this vehicle (`null` when none). 404 for another account's vehicle.                                                                                                |
| `POST /vehicles/:vehicleId/assistant/questions` | `{ question }` (3–500 characters, `assistantQuestionSchema`) → `{ answer, answered, sources[{ citation, page, section, excerpt }], manual }`. 409 without a manual, 503 when the assistant isn't set up or the RAG service fails, 10 a minute per client. |

The order is fixed: ownership first (404), then the server's state (503), then the manual (409), so another account's vehicle never reveals anything. A POST carries the question because request URLs are logged and bodies never are.

The RAG call (`RagClient`): `POST <RAG_API_URL>/v1/rag/query` with `collections: [RAG_MANUALS_COLLECTION]`, `documentIds: [manual.documentId]`, `topK: 5` and `retrievalMode: "hybrid"`, timed out after `RAG_TIMEOUT_MS`. `answered` is false when the RAG service gives its "I don't know based on the provided documents." reply. Excerpts are cut to 600 characters.

## 5. Web

`/assistant` (sidebar, Intelligence), for the active vehicle: the manual's title and the AI note, suggested questions on an empty page, then each question with its answer, the "AI answer" label and the manual pages it used (an accordion with each passage). Every state is there: loading, no vehicle, not set up, no manual for this car, waiting ("Reading the manual. This can take a minute."), the manual doesn't cover it, and a failure with "Try again". It needs the connection (a server-only action). The browser waits up to three minutes for an answer.

To design: the screens aren't in Stitch yet ("Assistant — Desktop" / "Assistant — Mobile"); the page is built from the Diagnostics layout and the design skill until they are.

## 6. Running the RAG service

- **Locally:** run the RAG service (its README) in local mode on its own port, set `RAG_API_URL=http://localhost:3000` (and give AutoMate's API another `PORT`), add a manual, open `/assistant`.
- **With keys** (anything shared): create a tenant for AutoMate with the admin key, then two app keys: one with `query` for the API (`RAG_API_KEY`), one with `collections:write` and `documents:write` for the script (`RAG_INGEST_KEY`). Use https between the two unless they share a machine or private network.
- **Answer quality and speed depend on the RAG service's LLM, not on AutoMate.** On a CPU, `qwen2.5:7b` answered the Victoris questions well in about three minutes; `qwen2.5:0.5b` answered in about ten seconds but got facts wrong. Changing the LLM changes only the wording and accuracy of answers; the passages found depend on the embedding model, and changing that means re-indexing every manual.
- **Free hosting:** the RAG service needs about 400 MB of memory with its embedding model and a persistent database (PostgreSQL with pgvector), and an LLM it can reach. Where it runs, and which LLM, are still open (a hosted LLM would receive each question and the manual passages).
