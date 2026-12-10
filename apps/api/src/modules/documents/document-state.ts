import { addDays, DocumentState, documentState, EXPIRING_DAYS } from "@automate/shared";

const DAY_MS = 86_400_000;

/** Whole days from `today` to `date` (both calendar dates in the account's zone). */
export const daysBetween = (today: string, date: string) =>
  Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS);

/** Shared with the web, which works states out again for its offline copy. */
export { documentState };

/** The expiry window a state covers, for filtering in the database. */
export function stateWindow(
  state: DocumentState,
  today: string,
): Partial<Record<"lt" | "lte" | "gt" | "gte", string>> | null {
  const edge = addDays(today, EXPIRING_DAYS);
  switch (state) {
    case DocumentState.EXPIRED:
      return { lt: today };
    case DocumentState.EXPIRING:
      return { gte: today, lte: edge };
    case DocumentState.VALID:
      return { gt: edge };
    case DocumentState.NO_EXPIRY:
      return null;
  }
}
