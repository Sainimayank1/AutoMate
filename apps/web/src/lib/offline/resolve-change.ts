/**
 * After a 412 (the record changed on the server since the device saw it), decides field by field
 * what a queued edit or delete should do (docs/architecture/offline.md §7):
 *
 * - `applied`: every field this edit changes already has its value on the server. The edit got
 *   through earlier and only its answer was lost.
 * - `rebase`: the server changed nothing this edit touches (a side effect such as the odometer, or
 *   the same value). Send it again with the server's version.
 * - `conflict`: the server changed a field this edit changes, to something else. The person decides.
 *
 * Only the fields the edit changes count: a form sends its unchanged fields too, and those are
 * the server's to keep. A delete counts every field the device saw as "touched": it never removes
 * a record whose fields someone else has changed.
 */
export type Resolution =
  { outcome: "applied" } | { outcome: "rebase" } | { outcome: "conflict"; fields: string[] };

type Fields = Record<string, unknown>;

export function resolveChange({
  base,
  mine,
  server,
}: {
  /** The record's fields as the device saw them before its change. */
  base: Fields;
  /** The fields the device's edit sets; null for a delete. */
  mine: Fields | null;
  /** The record as the server has it now. */
  server: Fields;
}): Resolution {
  if (mine === null) {
    const fields = Object.keys(base).filter((field) => !same(base[field], server[field]));
    return fields.length ? { outcome: "conflict", fields } : { outcome: "rebase" };
  }
  const touched = Object.keys(changedFields(mine, base));
  if (touched.every((field) => same(mine[field], server[field]))) return { outcome: "applied" };
  // A field the device never saw counts as changed on the server: nothing says otherwise.
  const fields = touched.filter(
    (field) =>
      !same(mine[field], server[field]) && (!(field in base) || !same(base[field], server[field])),
  );
  return fields.length ? { outcome: "conflict", fields } : { outcome: "rebase" };
}

/**
 * What an edit changes: the fields it sets to something other than what the device saw. Only these
 * are sent again after a 412, so a field changed elsewhere isn't put back to the device's old value.
 */
export function changedFields(mine: Fields, base: Fields): Fields {
  return Object.fromEntries(
    Object.entries(mine).filter(([field, value]) => !same(value, base[field])),
  );
}

const DECIMAL = /^-?\d+(\.\d+)?$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Values equal the way the API reads them: "640" and "640.00" are the same amount, an instant in
 * any offset the same instant, a blank the same as nothing, and a set of ids the same in any order.
 */
export function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string {
  if (value === undefined || value === null || value === "") return "null";
  if (typeof value === "number") return decimal(String(value));
  if (typeof value === "string") {
    if (DECIMAL.test(value)) return decimal(value);
    if (INSTANT.test(value)) return `@${Date.parse(value)}`;
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).sort().join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Fields)
      .filter(([, item]) => canonical(item) !== "null")
      .sort(([x], [y]) => (x < y ? -1 : 1));
    return `{${entries.map(([key, item]) => `${key}:${canonical(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Exact, without floats: "0640.50" → "640.5", "-0.0" → "0". */
function decimal(text: string): string {
  const negative = text.startsWith("-");
  const [whole = "0", fraction = ""] = text.replace("-", "").split(".");
  const digits = whole.replace(/^0+(?=\d)/, "");
  const decimals = fraction.replace(/0+$/, "");
  const result = decimals ? `${digits}.${decimals}` : digits;
  return negative && result !== "0" ? `-${result}` : result;
}
