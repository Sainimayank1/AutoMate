import { SYSTEM_EXPENSE_CATEGORIES } from "@automate/shared";

import type { PrismaClient } from "../../generated/prisma/client";

/** Any fixed number: the advisory lock that lets one seeder at a time in. */
const SEED_LOCK = 742_031_001;

/**
 * Upserts the system expense categories by key (idempotent: safe on every deploy and in tests).
 * Renames and new entries in SYSTEM_EXPENSE_CATEGORIES reach existing databases this way; ids
 * never change, so expenses keep pointing at the same rows.
 *
 * One seeder at a time (a transaction-scoped advisory lock, fine through a pooled connection):
 * two inserting the same new category at once can collide on the name constraint, which an
 * upsert by key doesn't cover. Instances starting together, or e2e test files on a fresh
 * database, then simply take turns.
 */
export async function seedSystemExpenseCategories(prisma: PrismaClient): Promise<number> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SEED_LOCK})`;
      let count = 0;
      for (const [order, category] of SYSTEM_EXPENSE_CATEGORIES.entries()) {
        const fields = { name: category.name, icon: category.icon, sortOrder: order };
        const parent = await tx.expenseCategory.upsert({
          where: { key: category.key },
          create: { key: category.key, costClass: category.costClass, ...fields },
          update: { costClass: category.costClass, ...fields },
        });
        for (const [index, item] of category.subcategories.entries()) {
          const subFields = {
            name: item.name,
            icon: category.icon,
            sortOrder: index,
            parentId: parent.id,
          };
          await tx.expenseCategory.upsert({
            where: { key: item.key },
            create: { key: item.key, ...subFields },
            update: subFields,
          });
        }
        count += 1 + category.subcategories.length;
      }
      return count;
    },
    // Waiting for the lock counts against the transaction: room for a queue of seeders.
    { maxWait: 10_000, timeout: 60_000 },
  );
}
