import { type ExpenseCategory, FUEL_CATEGORY_KEY } from "@automate/shared";

/** Short names a link may use for a system category (`/expenses/new?category=parking`). */
export const CATEGORY_ALIASES: Record<string, string> = {
  parking: "DAILY_USAGE.PARKING",
  toll: "DAILY_USAGE.TOLL",
  fuel: FUEL_CATEGORY_KEY,
  maintenance: "MAINTENANCE",
  repair: "REPAIRS",
  insurance: "INSURANCE_LEGAL",
};

/** A `?category=` value as a system key: an alias, or the key itself in any case. */
export const linkCategoryKey = (value: string) =>
  CATEGORY_ALIASES[value.toLowerCase()] ?? value.toUpperCase();

/**
 * The form's category (and subcategory) for a system key, when it's in use. Custom categories
 * have no key, so a link can't name them; nothing is ever created from a link.
 */
export function linkCategoryChoice(categories: ExpenseCategory[], key: string) {
  for (const category of categories.filter((item) => item.active)) {
    if (category.key === key) return { categoryId: category.id, subcategoryId: "" };
    const sub = category.subcategories.find((item) => item.active && item.key === key);
    if (sub) return { categoryId: category.id, subcategoryId: sub.id };
  }
  return null;
}
