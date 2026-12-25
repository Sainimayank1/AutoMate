# Assistant (M9): design

Questions about a vehicle, answered from its owner's manual, with the pages the answer came from. Product scope: [MODULES.md M9](../MODULES.md#module-9--assistant-owners-manual). The search and the answer are done by a separate service, the **RAG service** ([github.com/Sainimayank1/rag](https://github.com/Sainimayank1/rag)); AutoMate keeps the catalogue of manuals, checks ownership and shows the answer.

## 1. Decisions

- **Answers come from the manual only.** The RAG service finds the manual's passages that match the question (hybrid search: meaning plus exact words such as a warning light's name) and has its LLM answer from those passages alone, citing them as [1], [2]. When the passages don't hold the answer, it says so instead of guessing. No general chat and no advice beyond the manual.
- **Manuals are reference data, one per model.** An operator adds each manual once (`pnpm manuals:add`, §3) and every owner of that model uses it. Users don't upload manuals: a 35 MB, 800-page PDF takes minutes of CPU to index, more than a free host's request allows.
- **Off unless configured.** Without `RAG_API_URL` the assistant page says it isn't set up and nothing else changes. The rest of AutoMate never depends on the RAG service.
- **Server to server.** The browser talks only to AutoMate's API. The API calls the RAG service with a key scoped to `query`, which never reaches the browser.
- **A history per vehicle, never logged.** Each finished answer is kept with its question in the vehicle's history (`assistant_questions`, migration `add_assistant_questions`), visible only to the person who asked (members of a shared vehicle too), until they clear it or delete the vehicle or account. It isn't in backups, so a transferred car arrives without the previous owner's questions. Questions are never logged (they can be personal); failures log the HTTP status only.
- **Streamed.** The answer appears as the LLM writes it: on a CPU the first words come in seconds while the whole answer can take a minute or more.
- **Labelled as AI.** Each answer carries an "AI answer" label and its sources, and the page tells people to check safety matters with a workshop (design skill: AI advice is always kept apart from recorded data).

## 2. Matching a vehicle to its manual

`vehicle_manuals` rows (`VehicleManual`, migration `add_vehicle_manuals`) hold the make, the model's lower-case words, an optional range of model years, the title, and where the manual lives in the RAG service (`externalId`, and `documentId`, which limits the search to that one document).

A vehicle matches a manual (`manual-match.ts`, tested) when:

- the make is the same, ignoring case (the garage's manufacturer picker gives one spelling per make);
- the vehicle's model words start with the manual's words: "victoris" covers "Victoris", "Victoris ZXi+" and "victoris zxi (o)", but not "Vic";
- its manufacturing year is in the manual's range (open ends allowed).

The most specific model wins, then the newest range.

## 3. Managing manuals (operators)

From `apps/api`, with `DATABASE_URL` and `RAG_API_URL` set (and `RAG_INGEST_KEY` when the RAG service uses keys); `prisma/manuals.ts`:

```bash
pnpm manuals:add --file ~/manuals/victoris.pdf --make "Maruti Suzuki" --model Victoris --from 2025 \
  --title "Maruti Suzuki Victoris owner's manual"
pnpm manuals:list                                    # ids, makes, models, years and titles
pnpm manuals:remove --id maruti-suzuki-victoris-2025
```

The script creates the `manuals` collection if needed, uploads the file under an `externalId` (default: make, model and first year, e.g. `maruti-suzuki-victoris-2025`; pass `--id` to choose one), waits until the RAG service has indexed it, then adds or updates the `vehicle_manuals` row. Running it again with the same id replaces the manual (a new version in the RAG service); the same file is left as it is, and one whose indexing failed is indexed again. The Victoris manual (777 pages, 34.7 MB) indexed in about five minutes on an 8-core CPU; the RAG service's `MAX_UPLOAD_BYTES` (25 MiB by default) must allow the file.

`remove` takes the manual out of AutoMate first (its cars then show "No owner's manual for this car yet"), then deletes the document from the RAG service. If the second step fails, running `remove` again finishes it. Owners' history stays.

## 4. API

| Route                                                  | What it does                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /vehicles/:vehicleId/assistant`                   | `{ configured, manual }`: whether the server has the assistant and which manual covers this vehicle (`null` when none). 404 for another account's vehicle.                                                                                                                                                                    |
| `POST /vehicles/:vehicleId/assistant/questions`        | `{ question }` (3–500 characters, `assistantQuestionSchema`) → the saved exchange `{ id, question, answer, answered, sources[{ citation, page, section, excerpt }], createdAt }` plus `manual`. 409 without a manual, 503 when the assistant isn't set up or the RAG service fails, 10 a minute per client.                   |
| `POST /vehicles/:vehicleId/assistant/questions/stream` | The same, as server-sent events (`AssistantStreamEvent`): `sources` (with the manual), `token` pieces, then `done` with the saved exchange, or `error` with a message. Every refusal comes before the stream as a normal JSON error; an answer that fails or is abandoned part-way isn't saved. Shares the 10-a-minute limit. |
| `GET /vehicles/:vehicleId/assistant/questions`         | The history, newest first, paginated (`?page&pageSize`).                                                                                                                                                                                                                                                                      |
| `DELETE /vehicles/:vehicleId/assistant/questions`      | Clears the vehicle's history (204).                                                                                                                                                                                                                                                                                           |

The order is fixed: ownership first (404), then the server's state (503), then the manual (409), so another account's vehicle never reveals anything. A POST carries the question because request URLs are logged and bodies never are.

The RAG call (`RagClient`): `POST <RAG_API_URL>/v1/rag/query` (or `/v1/rag/query/stream`, read with the shared `splitServerSentEvents`) with `collections: [RAG_MANUALS_COLLECTION]`, `documentIds: [manual.documentId]`, `topK: 5` and `retrievalMode: "hybrid"`, timed out after `RAG_TIMEOUT_MS`. `answered` is false when the RAG service gives its "I don't know based on the provided documents." reply. Excerpts are cut to 600 characters.

## 5. Web

`/assistant` (sidebar, Intelligence), for the active vehicle: the manual's title and the AI note, suggested questions on an empty history ("Clear history" otherwise, with a confirmation), the history oldest first ("Show earlier questions" loads the next page: an infinite query, since a conversation reads top to bottom rather than through a pager), then the answer being written, word by word, with a "Writing" status. Each answer has the "AI answer" label, its date and, once finished, the manual pages it cites (all the pages searched when it cites none), in an accordion with each passage as flowing text (the PDF's column line breaks dropped). Every state is there: loading, no vehicle, not set up, no manual for this car, waiting ("Reading the manual. This can take a minute."), the manual doesn't cover it, and a failure with "Try again". It needs the connection (a server-only action). The stream goes through the API client (axios download progress), so sign-in and its refresh apply; the browser waits up to three minutes.

Stitch: "Assistant — Desktop / Mobile" and "Assistant — Empty — Desktop / Mobile".

## 6. Running the RAG service

- **Locally:** run the RAG service (its README) in local mode on another port than AutoMate's API, e.g. `PORT=3300 pnpm start:dev` in the RAG repository, set `RAG_API_URL=http://localhost:3300` in `apps/api/.env`, add a manual, open `/assistant`.
- **With keys** (anything shared): create a tenant for AutoMate with the admin key, then two app keys: one with `query` for the API (`RAG_API_KEY`), one with `collections:write` and `documents:write` for the script (`RAG_INGEST_KEY`). Use https between the two unless they share a machine or private network.
- **Answer quality and speed depend on the RAG service's LLM, not on AutoMate.** On a CPU, `qwen2.5:7b` answered the Victoris questions well in about three minutes; `qwen2.5:0.5b` answered in about ten seconds but got facts wrong. Changing the LLM changes only the wording and accuracy of answers; the passages found depend on the embedding model, and changing that means re-indexing every manual.
- **Free hosting:** the RAG service needs about 400 MB of memory with its embedding model and a persistent database (PostgreSQL with pgvector), and an LLM it can reach. Where it runs, and which LLM, are still open (a hosted LLM would receive each question and the manual passages).
