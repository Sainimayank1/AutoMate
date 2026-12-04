import { distanceToKm, DistanceUnit, type TripImportField } from "@automate/shared";

import { dateHint, parseDate, ungroup } from "@/modules/expenses/expense-import";

/** One file row's cells by trip field ("" when unmapped or empty). */
export type MappedRow = { line: number } & Record<TripImportField, string>;

/**
 * The file's rows read through the column mapping: the header row names the columns. Returns
 * the headers a mapping names that the file doesn't have, instead, when there are any.
 */
export function mapRows(
  table: string[][],
  columns: Partial<Record<TripImportField, string>>,
): MappedRow[] | { unknown: string[] } {
  const [header = [], ...rows] = table;
  const names = header.map((cell) => cell.trim().toLowerCase());
  const index = Object.fromEntries(
    Object.entries(columns).map(([field, name]) => [
      field,
      names.indexOf(name.trim().toLowerCase()),
    ]),
  ) as Partial<Record<TripImportField, number>>;
  const unknown = Object.entries(index)
    .filter(([, at]) => at === -1)
    .map(([field]) => columns[field as TripImportField]!);
  if (unknown.length) return { unknown };
  return rows.map((cells, row) => {
    const cell = (field: TripImportField) => {
      const at = index[field];
      return at === undefined ? "" : (cells[at] ?? "").trim();
    };
    return {
      line: row + 2,
      date: cell("date"),
      endDate: cell("endDate"),
      startTime: cell("startTime"),
      endTime: cell("endTime"),
      type: cell("type"),
      title: cell("title"),
      origin: cell("origin"),
      destination: cell("destination"),
      startKm: cell("startKm"),
      endKm: cell("endKm"),
      distanceKm: cell("distanceKm"),
      notes: cell("notes"),
    };
  });
}

/**
 * The distance unit a mapped column is in, from its header ("Distance (mi)", "Start miles",
 * "Odometer (km)"); the account's own when the header doesn't say.
 */
export function unitOfColumn(header: string | undefined, account: DistanceUnit): DistanceUnit {
  const name = header?.toLowerCase() ?? "";
  if (/\(mi\)|\bmi\b|\bmiles?\b/.test(name)) return DistanceUnit.MI;
  if (/\(km\)|\bkm\b|kilomet/.test(name)) return DistanceUnit.KM;
  return account;
}

/**
 * "1,234 km" or "767 mi" → km as a decimal string, to `places` (0 for odometer readings); null
 * when it isn't a plain number ("12,5" is a decimal comma, not 125).
 */
export function parseKm(
  value: string,
  unit: DistanceUnit = DistanceUnit.KM,
  places = 1,
): string | null {
  const clean = ungroup(value.replace(/\s/g, "").replace(/(km|mi|miles?)$/i, ""));
  if (clean === null || !/^\d+(\.\d+)?$/.test(clean)) return null;
  return unit === DistanceUnit.KM ? clean : distanceToKm(clean, unit, places);
}

/** "6:05" → "06:05"; anything else as written (the trip schema says what's wrong). */
export const parseTime = (value: string) => (/^\d:\d{2}$/.test(value) ? `0${value}` : value);

/** ISO (2026-11-22) or slashed dates in the account's order, as the expense import reads them. */
export { dateHint, parseDate };
