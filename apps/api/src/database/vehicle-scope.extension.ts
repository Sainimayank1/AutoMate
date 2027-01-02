import { ForbiddenException } from "@nestjs/common";

import type { VehicleScope } from "@/common/vehicle-scope";

type Args = Record<string, unknown>;
type Filter = (vehicleId: string) => Args;

const ofVehicle: Filter = (vehicleId) => ({ vehicleId });
const through =
  (relation: string): Filter =>
  (vehicleId) => ({ [relation]: { vehicleId } });

/** How each model's rows are tied to a vehicle. A model left out isn't a vehicle's record. */
const VEHICLE_FILTERS: Record<string, Filter> = {
  Vehicle: (id) => ({ id }),
  FuelEntry: ofVehicle,
  Expense: ofVehicle,
  RecurringExpense: ofVehicle,
  ExpenseBudget: ofVehicle,
  VehicleLoan: ofVehicle,
  Document: ofVehicle,
  MaintenanceSchedule: ofVehicle,
  ServiceRecord: ofVehicle,
  VehicleComponent: ofVehicle,
  Inspection: ofVehicle,
  Trip: ofVehicle,
  DiagnosticScan: ofVehicle,
  TripCost: through("trip"),
  TripStop: through("trip"),
  TripAttachment: through("trip"),
  RecurringOccurrence: through("recurring"),
  LoanRateChange: through("loan"),
  LoanStatement: through("loan"),
  ServiceRecordItem: through("record"),
  ComponentEvent: through("component"),
  InspectionItem: through("inspection"),
  DiagnosticScanCode: through("scan"),
  Attachment: (vehicleId) => ({
    OR: [
      { vehicleId },
      ...["expense", "serviceRecord", "component", "inspection"].map((owner) => ({
        [owner]: { vehicleId },
      })),
    ],
  }),
};
/** The owner's own lists: a member reads only what this vehicle's records use. */
const READ_FILTERS: Record<string, Filter> = {
  FuelStation: (vehicleId) => ({ fillUps: { some: { vehicleId } } }),
};

/** Models with `createdById` and `updatedById`. */
const AUTHORED = new Set([
  "FuelEntry",
  "Expense",
  "RecurringExpense",
  "ExpenseBudget",
  "VehicleLoan",
  "Document",
  "MaintenanceSchedule",
  "ServiceRecord",
  "VehicleComponent",
  "Inspection",
  "Trip",
  "TripCost",
  "DiagnosticScan",
]);

const rowsOf = (data: unknown) => (Array.isArray(data) ? data : [data]) as Args[];
const mapRows = (data: unknown, change: (row: Args) => Args) =>
  Array.isArray(data) ? (data as Args[]).map(change) : change(data as Args);

/**
 * What every query goes through (PrismaService):
 * - authorship: rows are stamped with the signed-in user, never with an id from the client;
 * - containment: a member acting on a shared vehicle works in its owner's account, so each query is
 *   also held to that one vehicle. An id of another of the owner's vehicles finds nothing, whatever
 *   the service checked. Raw SQL isn't covered: it must filter by `vehicle_id` itself.
 */
export function scopedArgs(
  model: string,
  operation: string,
  input: unknown,
  actorId: string | undefined,
  guest: VehicleScope | undefined,
): Args {
  const args = { ...(input as Args | undefined) };
  const creates = operation.startsWith("create") || operation === "upsert";
  const updates = operation.startsWith("update") || operation === "upsert";
  const createKey = operation === "upsert" ? "create" : "data";
  const updateKey = operation === "upsert" ? "update" : "data";

  if (AUTHORED.has(model)) {
    if (creates) {
      args[createKey] = mapRows(args[createKey], (row) => ({
        ...row,
        createdById: actorId ?? row.createdById ?? row.userId,
      }));
    }
    if (updates && actorId) {
      args[updateKey] = { ...(args[updateKey] as Args), updatedById: actorId };
    }
  }

  if (!guest) return args;
  const filter =
    VEHICLE_FILTERS[model] ?? (/^(find|count|agg|group)/.test(operation) && READ_FILTERS[model]);
  if (!filter) return args;
  const written = [
    ...(creates ? rowsOf(args[createKey]) : []),
    ...(updates ? rowsOf(args[updateKey]) : []),
  ];
  if (
    written.some((row) => row.vehicleId !== undefined && row.vehicleId !== guest.vehicleId) ||
    (creates && model === "Vehicle")
  ) {
    throw new ForbiddenException("Only the vehicle's owner can move records to another vehicle.");
  }
  if (operation.startsWith("create")) return args;
  const where = (args.where ?? {}) as Args;
  const and = where.AND === undefined ? [] : rowsOf(where.AND);
  return { ...args, where: { ...where, AND: [...and, filter(guest.vehicleId)] } };
}
