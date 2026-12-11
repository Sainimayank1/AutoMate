import { type Page, PAGE_SIZE_MAX } from "@automate/shared";
import { type QueryClient, queryOptions } from "@tanstack/react-query";

/**
 * Offline filters (offline.md §5): a full copy of a list, kept like any query, answers the views
 * nothing was kept for (another search, filter, sort or page) with the shared rules from
 * `@automate/shared` (list-filters.ts), which the API's own results are tested against.
 */

/** Longer lists are kept as incomplete and never filtered offline: a partial answer would mislead. */
const MAX_ROWS = 2000;

export interface OfflineCopy<T> {
  rows: T[];
  complete: boolean;
  /** When it was fetched: the date its answers show. */
  fetchedAt: number;
}

/** What a list view shows offline, worked out on the device; undefined when it can't be. */
export type OfflineAnswer = (
  client: QueryClient,
) => Promise<{ data: unknown; updatedAt: number } | undefined>;

/** A full copy of one list: every page, in the API's default order. */
export const offlineCopyQuery = <T>(
  key: readonly string[],
  page: (params: { page: number; pageSize: number }) => Promise<Page<T>>,
) =>
  queryOptions({
    queryKey: ["offline-copy", ...key],
    queryFn: async (): Promise<OfflineCopy<T>> => {
      const fetchedAt = Date.now();
      const rows: T[] = [];
      for (let n = 1; ; n++) {
        const result = await page({ page: n, pageSize: PAGE_SIZE_MAX });
        if (result.meta.total > MAX_ROWS) return { rows: [], complete: false, fetchedAt };
        rows.push(...result.items);
        if (n >= result.meta.totalPages) return { rows, complete: true, fetchedAt };
      }
    },
  });

/** The `meta.offline` of a list query: its answer from the copy, dated like the copy. */
export const answerFrom =
  <T>(
    copy: ReturnType<typeof offlineCopyQuery<T>>,
    answer: (rows: T[]) => unknown,
  ): OfflineAnswer =>
  async (client) => {
    const full = await client.ensureQueryData(copy);
    return full.complete ? { data: answer(full.rows), updatedAt: full.fetchedAt } : undefined;
  };
