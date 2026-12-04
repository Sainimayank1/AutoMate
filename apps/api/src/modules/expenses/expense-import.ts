import { DateFormat, PaymentMethod } from "@automate/shared";

/** One data row of an import, its cells by meaning (blank when the column isn't there). */
export type RawRow = {
  line: number;
  date: string;
  title: string;
  category: string;
  subcategory: string;
  amount: string;
  payment: string;
  vendor: string;
  source: string;
  notes: string;
};
type Field = Exclude<keyof RawRow, "line">;

/** Header names per field, lower case: the export's first, then common alternatives. */
const HEADERS: Record<Field, string[]> = {
  date: ["date"],
  title: ["title", "description"],
  category: ["category"],
  subcategory: ["subcategory"],
  amount: ["amount (inr)", "amount"],
  payment: ["payment method", "payment"],
  vendor: ["vendor"],
  source: ["source"],
  notes: ["notes"],
};
const REQUIRED: Field[] = ["date", "title", "category", "amount"];
/** "Amount (USD)": an amount column that names its currency. */
const AMOUNT_IN = /^amount \(([a-z]{3})\)$/;

/**
 * The header row maps columns to fields; the rest become rows (line numbers from 2). `currency`
 * (the account's) names the amount column when it's missing.
 */
export function readRows(table: string[][], currency = "INR"): RawRow[] | { missing: string[] } {
  const [header = [], ...data] = table;
  const names = header.map((name) => name.trim().toLowerCase());
  const index = Object.fromEntries(
    (Object.keys(HEADERS) as Field[]).map((field) => [
      field,
      names.findIndex(
        (name) => HEADERS[field].includes(name) || (field === "amount" && AMOUNT_IN.test(name)),
      ),
    ]),
  ) as Record<Field, number>;
  const missing = REQUIRED.filter((field) => index[field] < 0);
  if (missing.length) {
    return {
      missing: missing.map((field) =>
        field === "amount" ? `amount (${currency.toLowerCase()})` : HEADERS[field][0]!,
      ),
    };
  }
  return data.map((cells, i) => {
    const cell = (field: Field) => (index[field] < 0 ? "" : (cells[index[field]] ?? "").trim());
    return {
      line: i + 2,
      date: cell("date"),
      title: cell("title"),
      category: cell("category"),
      subcategory: cell("subcategory"),
      amount: cell("amount"),
      payment: cell("payment"),
      vendor: cell("vendor"),
      source: cell("source"),
      notes: cell("notes"),
    };
  });
}

/** The currency an "Amount (USD)" header names ("USD"); null for a plain "Amount". */
export function fileCurrency(table: string[][]): string | null {
  for (const name of table[0] ?? []) {
    const named = AMOUNT_IN.exec(name.trim().toLowerCase());
    if (named) return named[1]!.toUpperCase();
  }
  return null;
}

/** How to write a date, for messages: the account's order, and ISO. */
export const dateHint = (format: DateFormat) =>
  format === DateFormat.YMD
    ? "YYYY-MM-DD"
    : `${format === DateFormat.MDY ? "MM/DD/YYYY" : "DD/MM/YYYY"} or YYYY-MM-DD`;

/**
 * "2026-11-21" (or 2026/11/21), or "21/11/2026" / "21-11-2026" read in the account's order (day
 * first unless it writes month first), to ISO; null if not a real date.
 */
export function parseDate(value: string, format: DateFormat = DateFormat.DMY): string | null {
  const iso = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(value);
  const slashed = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  const [first, second] =
    format === DateFormat.MDY ? [slashed?.[2], slashed?.[1]] : [slashed?.[1], slashed?.[2]];
  const [year, month, day] = iso
    ? [iso[1]!, iso[2]!, iso[3]!]
    : slashed
      ? [slashed[3]!, second!.padStart(2, "0"), first!.padStart(2, "0")]
      : [];
  if (!year) return null;
  const date = `${year}-${month}-${day}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
    ? date
    : null;
}

/**
 * Drops thousands separators ("1,25,000.50", "1,000,000"); null when the commas aren't digit
 * groups, so a decimal comma ("1500,50") is refused instead of read as 150050.
 */
export function ungroup(value: string): string | null {
  if (!value.includes(",")) return value;
  return /^-?\d{1,3}(?:(?:,\d{2})*,\d{3}|(?:,\d{3})+)(?:\.\d+)?$/.test(value)
    ? value.replace(/,/g, "")
    : null;
}

/**
 * "₹1,500.00" or "INR 1,500" to "1500.00", with the account's currency symbol or code only (a "$"
 * in a rupee account isn't read as rupees); a negative amount is a refund (exported refunds are
 * negative).
 */
export function parseAmount(
  value: string,
  { code, symbol }: { code: string; symbol: string } = { code: "INR", symbol: "₹" },
): { amount: string } | "refund" | null {
  const bare = value.replace(/\s/g, "").replaceAll(symbol, "");
  const clean = ungroup(bare.replace(new RegExp(`^${code}|${code}$`, "i"), ""));
  if (clean === null || !/^-?\d+(\.\d{1,2})?$/.test(clean)) return null;
  return clean.startsWith("-") ? "refund" : { amount: clean };
}

const squash = (value: string) => value.toLowerCase().replace(/[\s_-]/g, "");

/** A payment method by its value or label ("Net banking", "NET_BANKING"); null when blank. */
export function parsePayment(value: string): PaymentMethod | null | "unknown" {
  if (!value) return null;
  return (
    Object.values(PaymentMethod).find((method) => squash(method) === squash(value)) ?? "unknown"
  );
}

/** Rows the export marks as coming from another module are already linked there. */
export const isLinkedSource = (source: string) =>
  !!source && !["manual", "imported", "import"].includes(source.trim().toLowerCase());
