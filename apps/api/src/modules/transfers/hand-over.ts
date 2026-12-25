import { Prisma } from "@/generated/prisma/client";

/** Every table with an account and a vehicle that holds the vehicle's history. */
export const VEHICLE_RECORD_TABLES = [
  "diagnostic_scans",
  "documents",
  "expense_budgets",
  "expenses",
  "fuel_entries",
  "inspections",
  "maintenance_schedules",
  "recurring_expenses",
  "service_records",
  "trips",
  "vehicle_components",
  "vehicle_loans",
] as const;

type Tx = Prisma.TransactionClient;
type Move = { vehicleId: string; from: string; to: string };

/**
 * Gives a vehicle and everything recorded on it to another account, in place: ids, dates and
 * authors stay as they are. Runs in the caller's transaction, with the vehicle locked. Raw SQL, so
 * `updated_at` and `updated_by_id` don't claim that every record was edited.
 */
export async function handOver(tx: Tx, move: Move): Promise<void> {
  const { vehicleId, to } = move;
  const user = Prisma.sql`user_id = ${to}::uuid`;
  const ofVehicle = (table: string) =>
    Prisma.sql`SELECT id FROM ${Prisma.raw(`"${table}"`)} WHERE vehicle_id = ${vehicleId}::uuid`;

  // Before the records change hands: these find the sender's own lists through them.
  await moveExpenseCategories(tx, move);
  await moveTripCategories(tx, move);
  await moveWorkshops(tx, move);
  await moveStations(tx, move);
  await splitSharedExpenses(tx, move);

  await tx.$executeRaw`UPDATE vehicles SET ${user} WHERE id = ${vehicleId}::uuid`;
  for (const table of VEHICLE_RECORD_TABLES) {
    await tx.$executeRaw`UPDATE ${Prisma.raw(`"${table}"`)} SET ${user} WHERE vehicle_id = ${vehicleId}::uuid`;
  }
  await tx.$executeRaw`UPDATE trip_costs SET ${user} WHERE trip_id IN (${ofVehicle("trips")})`;
  await tx.$executeRaw`UPDATE trip_attachments SET ${user} WHERE trip_id IN (${ofVehicle("trips")})`;
  await tx.$executeRaw`UPDATE document_files SET ${user} WHERE document_id IN (${ofVehicle("documents")})`;
  await tx.$executeRaw`
    UPDATE attachments SET ${user}
    WHERE vehicle_id = ${vehicleId}::uuid
       OR expense_id IN (${ofVehicle("expenses")})
       OR service_record_id IN (${ofVehicle("service_records")})
       OR component_id IN (${ofVehicle("vehicle_components")})
       OR inspection_id IN (${ofVehicle("inspections")})`;
}

const relink = (
  tx: Tx,
  table: string,
  column: string,
  vehicleId: string,
  from: string,
  to: string,
) =>
  tx.$executeRaw`
    UPDATE ${Prisma.raw(`"${table}"`)} SET ${Prisma.raw(`"${column}"`)} = ${to}::uuid
    WHERE vehicle_id = ${vehicleId}::uuid AND ${Prisma.raw(`"${column}"`)} = ${from}::uuid`;

const sameName = (name: string) => ({ equals: name, mode: "insensitive" as const });

/** The sender's custom categories used here: the recipient's of the same name, or a copy. */
async function moveExpenseCategories(tx: Tx, { vehicleId, from, to }: Move) {
  const used = { some: { vehicleId } };
  const direct = await tx.expenseCategory.findMany({
    where: {
      userId: from,
      OR: [
        { expenses: used },
        { subExpenses: used },
        { recurring: used },
        { subRecurring: used },
        { budgets: used },
      ],
    },
  });
  const parents = await tx.expenseCategory.findMany({
    where: { userId: from, id: { in: direct.flatMap((row) => row.parentId ?? []) } },
  });
  const all = [...new Map([...parents, ...direct].map((row) => [row.id, row])).values()];
  const ids = new Map<string, string>();
  // Parents first, so a subcategory lands under its parent's new id.
  for (const row of [...all.filter((r) => !r.parentId), ...all.filter((r) => r.parentId)]) {
    const parentId = row.parentId && (ids.get(row.parentId) ?? row.parentId);
    const found = await tx.expenseCategory.findFirst({
      where: { userId: to, parentId, name: sameName(row.name) },
      select: { id: true },
    });
    const { name, icon, costClass, active, sortOrder } = row;
    const target =
      found ??
      (await tx.expenseCategory.create({
        data: { userId: to, parentId, name, icon, costClass, active, sortOrder },
        select: { id: true },
      }));
    ids.set(row.id, target.id);
  }
  for (const [old, id] of ids) {
    for (const table of ["expenses", "recurring_expenses"]) {
      await relink(tx, table, "category_id", vehicleId, old, id);
      await relink(tx, table, "subcategory_id", vehicleId, old, id);
    }
    await relink(tx, "expense_budgets", "category_id", vehicleId, old, id);
  }
}

async function moveTripCategories(tx: Tx, { vehicleId, from, to }: Move) {
  const used = await tx.tripCategory.findMany({
    where: { userId: from, trips: { some: { vehicleId } } },
  });
  for (const { id, name, archivedAt } of used) {
    const target =
      (await tx.tripCategory.findFirst({ where: { userId: to, name: sameName(name) } })) ??
      (await tx.tripCategory.create({ data: { userId: to, name, archivedAt } }));
    await relink(tx, "trips", "category_id", vehicleId, id, target.id);
  }
}

async function moveWorkshops(tx: Tx, { vehicleId, from, to }: Move) {
  const here = { some: { vehicleId } };
  const used = await tx.serviceProvider.findMany({
    where: { userId: from, OR: [{ records: here }, { components: here }, { inspections: here }] },
  });
  for (const { id, name, type, phone, email, address, city, archivedAt } of used) {
    // Without the sender's own notes and preference.
    const target =
      (await tx.serviceProvider.findFirst({ where: { userId: to, name: sameName(name) } })) ??
      (await tx.serviceProvider.create({
        data: { userId: to, name, type, phone, email, address, city, archivedAt },
      }));
    for (const table of ["service_records", "vehicle_components", "inspections"]) {
      await relink(tx, table, "provider_id", vehicleId, id, target.id);
    }
  }
}

/** The database drops a station of the sender's once no fill-up is linked to it. */
async function moveStations(tx: Tx, { vehicleId, from, to }: Move) {
  const used = await tx.fuelStation.findMany({
    where: { userId: from, fillUps: { some: { vehicleId } } },
  });
  for (const { id, source, sourceId, name, address, latitude, longitude } of used) {
    const target =
      (sourceId && (await tx.fuelStation.findFirst({ where: { userId: to, source, sourceId } }))) ||
      (await tx.fuelStation.create({
        data: { userId: to, source, sourceId, name, address, latitude, longitude },
      }));
    await relink(tx, "fuel_entries", "station_id", vehicleId, id, target.id);
  }
}

/** A cost split with a vehicle that stays behind: each side keeps its own share. */
async function splitSharedExpenses(tx: Tx, { vehicleId }: Move) {
  await tx.$executeRaw`
    UPDATE expenses SET shared_group_id = NULL
    WHERE shared_group_id IN (
      SELECT shared_group_id FROM expenses
      WHERE vehicle_id = ${vehicleId}::uuid AND shared_group_id IS NOT NULL
    ) AND (
      vehicle_id = ${vehicleId}::uuid
      OR shared_group_id IN (
        SELECT shared_group_id FROM expenses GROUP BY shared_group_id
        HAVING count(*) FILTER (WHERE vehicle_id <> ${vehicleId}::uuid) = 1
      )
    )`;
}
