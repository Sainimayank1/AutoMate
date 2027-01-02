/**
 * MCP tools for loans, recurring payments, budgets, schedules, inspections, parts, workshops, trip
 * plans and reminders: each kind added (once, when retried), changed one field at a time and deleted
 * after a yes, with the same permissions, roles and isolation as the other tools.
 */
import { randomUUID } from "node:crypto";

import {
  addDays,
  COMPONENT_KIND_KEYS,
  INSPECTION_AREA_KEYS,
  INSPECTION_TEMPLATES,
  type LoanPayment,
  type LoanProgress,
  MCP_SCOPE_NAMES,
  type RecurringPayment,
  todayIn,
  type Vehicle,
  type VehicleLoan,
} from "@automate/shared";
import type { Client } from "@modelcontextprotocol/client";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { seedSystemExpenseCategories } from "@/modules/expenses/expense-categories.seed";

import { mcpHelpers, type Person, startApp } from "./support/mcp";

vi.hoisted(() =>
  Object.assign(process.env, { MCP_ENABLED: "true", APP_API_URL: "http://localhost:3999" }),
);

const today = todayIn("Asia/Kolkata", new Date());

describe("MCP tools for the other records (e2e)", () => {
  let app: NestExpressApplication;
  let t: ReturnType<typeof mcpHelpers>;
  let owner: Person;
  let car: Vehicle;
  /** Answers every question with yes. */
  let mcp: Client;
  let wash: string;
  let tripType: string;

  beforeAll(async () => {
    app = await startApp();
    t = mcpHelpers(app, "mcp-records.e2e.automate.test");
    await seedSystemExpenseCategories(t.prisma);
    wash = (await t.prisma.expenseCategory.findUniqueOrThrow({ where: { key: "DAILY_USAGE" } })).id;
    owner = await t.person();
    car = await t.addVehicle(owner);
    const first = await t.connect((await t.tokenFor(owner)).token);
    tripType = (await t.call<{ id: string }[]>(first, "list_trip_categories")).data[0]!.id;
  }, 40_000);
  // A connection of its own for each test: one may make only so many calls a minute.
  beforeEach(async () => {
    mcp = await t.connect((await t.tokenFor(owner)).token, { confirm: () => true });
  });
  afterAll(() => t.cleanUp());

  const ok = async <T = Record<string, unknown>>(tool: string, args: object, client = mcp) => {
    const answer = await t.call<T>(client, tool, { ...args });
    expect(answer.success, `${tool}: ${JSON.stringify(answer)}`).toBe(true);
    return answer.data;
  };
  const code = async (client: Client, tool: string, args: object) =>
    (await t.call(client, tool, { ...args })).error?.code;

  const loan = (more: object = {}) => ({
    vehicleId: car.id,
    lender: "HDFC Bank",
    principal: "800000",
    annualRate: "9",
    tenureMonths: 60,
    firstEmiDate: today,
    reminderDays: 7,
    ...more,
  });
  /** What each kind is made of, one field to change, what must stay, and the question's words. */
  const kinds = () =>
    [
      {
        noun: "loan",
        key: "loan",
        values: loan(),
        changes: { lender: "ICICI Bank" },
        stays: { method: "REDUCING", annualRate: "9.00" },
        asks: "ICICI Bank loan of 800000.00",
      },
      {
        noun: "recurring_payment",
        key: "payment",
        values: {
          vehicleId: car.id,
          title: "Parking",
          amount: "1500",
          categoryId: wash,
          every: 1,
          unit: "MONTH",
          startDate: today,
          reminderDays: 10,
        },
        changes: { amount: "1800" },
        stays: { title: "Parking", reminderDays: 10 },
        asks: '"Parking" of 1800.00',
      },
      {
        noun: "budget",
        key: "budget",
        values: { vehicleId: car.id, amount: "90000", period: "YEAR", alertPercent: 60 },
        changes: { amount: "95000" },
        stays: { period: "YEAR", alertPercent: 60 },
        asks: "yearly budget of 95000.00 for all spending",
      },
      {
        noun: "maintenance_schedule",
        key: "schedule",
        scoped: true,
        values: { name: "Engine oil", categoryKey: "ENGINE.ENGINE_OIL", intervalKm: 10000 },
        changes: { intervalMonths: 12 },
        stays: { name: "Engine oil", intervalKm: 10000 },
        asks: '"Engine oil"',
      },
      {
        noun: "inspection",
        key: "inspection",
        scoped: true,
        values: {
          kind: "SELF_CHECK",
          templateKey: INSPECTION_TEMPLATES[0].key,
          title: "Monthly check",
          date: today,
          items: [{ area: INSPECTION_AREA_KEYS[0], label: "Tread", condition: "GOOD" }],
        },
        changes: { notes: "Dry road" },
        stays: { title: "Monthly check" },
        asks: '"Monthly check"',
      },
      {
        noun: "vehicle_part",
        key: "part",
        scoped: true,
        values: { kind: COMPONENT_KIND_KEYS[0], name: "Front tyre", position: "Left" },
        changes: { brand: "MRF" },
        stays: { name: "Front tyre", position: "Left" },
        asks: '"Front tyre" (Left)',
      },
      {
        noun: "workshop",
        key: "workshop",
        values: { name: "City Motors", type: "INDEPENDENT", city: "Gurugram" },
        changes: { preferred: true },
        stays: { name: "City Motors", city: "Gurugram" },
        asks: '"City Motors"',
      },
      {
        noun: "trip_plan",
        key: "plan",
        values: {
          vehicleId: car.id,
          categoryId: tripType,
          title: "Jaipur",
          date: addDays(today, 9),
          method: "DISTANCE",
          plannedDistanceKm: "240",
        },
        changes: { estToll: "600" },
        stays: { title: "Jaipur" },
        asks: '"Jaipur"',
      },
      {
        noun: "reminder",
        key: "reminder",
        values: { vehicleId: car.id, title: "Renew the pass", dueDate: today, repeat: "MONTHLY" },
        changes: { notes: "At the gate" },
        stays: { title: "Renew the pass", repeat: "MONTHLY", remindDaysBefore: 1 },
        asks: '"Renew the pass"',
      },
    ] as {
      noun: string;
      key: string;
      scoped?: boolean;
      values: object;
      changes: object;
      stays: object;
      asks: string;
    }[];

  it("adds each kind once, changes only the field sent, and deletes after a yes", async () => {
    const silent = await t.connect((await t.tokenFor(owner)).token);
    const stranger = await t.connect((await t.tokenFor(await t.person("Mallory"))).token, {
      confirm: () => true,
    });
    for (const kind of kinds()) {
      const at = kind.scoped ? { vehicleId: car.id } : {};
      const id = randomUUID();
      const add = { ...at, [kind.key]: { ...kind.values, id } };
      for (let i = 0; i < 2; i++) expect((await ok(`create_${kind.noun}`, add)).id).toBe(id);
      const made = { ...at, id };
      const extra = { ...at, [kind.key]: { ...kind.values, userId: owner.id } };
      expect(await code(mcp, `create_${kind.noun}`, extra), kind.noun).toBe("INVALID_INPUT");

      // Someone else's: not there, whatever is asked.
      for (const [tool, args] of [
        [`get_${kind.noun}`, made],
        [`update_${kind.noun}`, { ...made, changes: kind.changes }],
        [`delete_${kind.noun}`, made],
      ] as const) {
        expect(await code(stranger, tool, args), tool).toBe("NOT_FOUND");
      }

      const changed = await ok(`update_${kind.noun}`, { ...made, changes: kind.changes });
      expect(changed, kind.noun).toMatchObject(kind.stays);
      expect(
        await code(mcp, `update_${kind.noun}`, {
          ...made,
          changes: kind.changes,
          expectedUpdatedAt: "2020-01-01T00:00:00.000Z",
        }),
        kind.noun,
      ).toBe("RECORD_CHANGED");

      expect(await code(silent, `delete_${kind.noun}`, made)).toBe("CONFIRMATION_REQUIRED");
      await ok(`get_${kind.noun}`, made);
      await ok(`delete_${kind.noun}`, made);
      expect(t.questions.at(-1)).toContain(kind.asks);
      expect(await code(mcp, `get_${kind.noun}`, made), kind.noun).toBe("NOT_FOUND");
    }
  }, 60_000);

  it("records EMIs and extras on a loan, and undoes them", async () => {
    const { id, recurringId } = await ok<VehicleLoan>("create_loan", { loan: loan() });
    const due = await ok<RecurringPayment[]>("list_payments_due", { recurringId });
    const emi = { id: recurringId, dueDate: due[0]!.dueDate };
    const pay = { ...emi, payment: { date: today, extraPrincipal: "5000" } };
    await ok("record_payment", pay);
    // Once per due date: a retry makes no second expense.
    await t.call(mcp, "record_payment", pay);
    const expenses = () => t.prisma.expense.count({ where: { loanId: id } });
    expect(await expenses()).toBe(2);

    const extra = { id: randomUUID(), date: today, amount: "20000" };
    for (let i = 0; i < 2; i++) await ok("record_loan_extra_payment", { id, payment: extra });
    expect(await expenses()).toBe(3);
    const progress = await ok<LoanProgress>("get_loan_progress", { id });
    expect(progress.extra).toMatchObject({ payments: 2, principal: "25000.00" });
    const before = await ok<VehicleLoan>("get_loan", { id });
    await ok("simulate_loan_extra_payment", { id, oneTime: "100000" });
    expect((await ok<VehicleLoan>("get_loan", { id })).outstanding).toBe(before.outstanding);
    const tooMuch = { id, payment: { date: today, amount: "9000000" } };
    expect((await t.call(mcp, "record_loan_extra_payment", tooMuch)).success).toBe(false);

    const [day] = await ok<LoanPayment[]>("list_loan_payments", { id, type: "EXTRA" });
    const entry = day!.entries.find((item) => item.expenseId === extra.id)!;
    await ok("delete_vehicle_expense", { id: entry.expenseId });
    expect(await expenses()).toBe(2);

    const later = { id: recurringId, dueDate: due[1]!.dueDate };
    await ok("postpone_payment", { ...later, to: addDays(later.dueDate, 2) });
    expect(await ok("skip_payment", later)).toMatchObject({ state: "SKIPPED" });
    expect(await ok("reset_payment", later)).not.toMatchObject({ state: "SKIPPED" });

    for (const [add, key, values, list, remove, sub] of [
      [
        "add_loan_rate_change",
        "rateChange",
        { effectiveFrom: addDays(today, 40), annualRate: "8.5" },
        "rateChanges",
        "delete_loan_rate_change",
        "changeId",
      ],
      [
        "add_loan_bank_balance",
        "statement",
        { date: today, outstanding: "770000" },
        "statements",
        "delete_loan_bank_balance",
        "statementId",
      ],
    ] as const) {
      const added = await ok<VehicleLoan>(add, { id, [key]: values });
      expect(added[list]).toHaveLength(1);
      expect(await code(mcp, remove, { id, [sub]: randomUUID() })).toBe("NOT_FOUND");
      expect((await ok<VehicleLoan>(remove, { id, [sub]: added[list][0]!.id }))[list]).toEqual([]);
    }
    // The loan goes; what was paid stays as expenses.
    await ok("delete_loan", { id });
    expect(
      await t.prisma.expense.count({ where: { vehicleId: car.id, title: { contains: "HDFC" } } }),
    ).toBe(2);
  }, 30_000);

  it("runs the actions that aren't plain changes", async () => {
    const at = { vehicleId: car.id };
    const all = Object.fromEntries(kinds().map((kind) => [kind.noun, kind]));
    const add = async (noun: string) =>
      (
        await ok<{ id: string }>(`create_${noun}`, {
          ...(all[noun]!.scoped && at),
          [all[noun]!.key]: all[noun]!.values,
        })
      ).id;

    const parking = await add("recurring_payment");
    for (const [action, status] of [
      ["pause", "PAUSED"],
      ["resume", "ACTIVE"],
      ["cancel", "CANCELLED"],
    ]) {
      expect(await ok("set_recurring_payment_status", { id: parking, action })).toMatchObject({
        status,
      });
    }

    const schedule = { ...at, id: await add("maintenance_schedule") };
    const paused = await ok("set_maintenance_schedule_paused", { ...schedule, paused: true });
    expect(paused.pausedAt).toBeTruthy();
    const resumed = await ok("set_maintenance_schedule_paused", { ...schedule, paused: false });
    expect(resumed.pausedAt).toBeNull();

    const part = { ...at, id: await add("vehicle_part") };
    const check = { date: today, condition: "MONITORING" };
    await ok("inspect_vehicle_part", { ...part, check });
    const fresh = await ok<{ id: string }>("replace_vehicle_part", {
      ...part,
      replacement: { date: today, totalAmount: "5400" },
    });
    expect(fresh.id).not.toBe(part.id);
    expect(await t.prisma.expense.count({ where: { vehicleId: car.id, amount: "5400" } })).toBe(1);
    await ok("retire_vehicle_part", { ...at, id: fresh.id, removal: { date: today } });

    const workshop = await add("workshop");
    const hidden = await ok("set_workshop_archived", { id: workshop, archived: true });
    expect(hidden.archivedAt).toBeTruthy();
    await ok("set_workshop_archived", { id: workshop, archived: false });

    const plan = await add("trip_plan");
    await ok("set_trip_plan_cancelled", { id: plan, cancelled: true });
    await ok("set_trip_plan_cancelled", { id: plan, cancelled: false });
    const route = { id: plan, trip: { method: "ROUTE", date: today } };
    expect((await t.call(mcp, "complete_trip_plan", route)).error?.message).toContain("map route");
    const trip = { method: "DISTANCE", date: today, distanceKm: "251" };
    expect(await ok("complete_trip_plan", { id: plan, trip })).toMatchObject({
      distanceKm: "251.0",
    });

    const reminder = await add("reminder");
    const done = { id: reminder, done: true, dueDate: today };
    const moved = await ok("set_reminder_done", done);
    expect(moved.dueDate).not.toBe(today);
    // Sent again: it doesn't move twice.
    expect((await ok("set_reminder_done", done)).dueDate).toBe(moved.dueDate);
  }, 30_000);

  it("keeps to the connection's permissions and each person's role", async () => {
    // What an app was given before these tools existed doesn't include them.
    const before = MCP_SCOPE_NAMES.filter(
      (scope) =>
        !scope.startsWith("automate.finance.") &&
        !["automate.maintenance.manage", "automate.reminders.write"].includes(scope),
    );
    const older = await t.connect((await t.tokenFor(owner, before)).token);
    const names = (await older.listTools()).tools.map((tool) => tool.name);
    for (const name of ["list_loans", "create_budget", "create_vehicle_part", "create_reminder"]) {
      expect(names).not.toContain(name);
    }
    expect(names).toContain("list_workshops");

    const as = async (role: "ADMIN" | "DRIVER" | "VIEWER") => {
      const person = await t.person("Priya Nair");
      await t.prisma.vehicleMember.create({
        data: { vehicleId: car.id, userId: person.id, role },
      });
      return t.connect((await t.tokenFor(person)).token, { confirm: () => true });
    };
    const [admin, driver, viewer] = [await as("ADMIN"), await as("DRIVER"), await as("VIEWER")];
    const { id } = await ok<{ id: string }>("create_loan", { loan: loan() }, admin);
    const schedule = {
      vehicleId: car.id,
      schedule: { name: "Coolant", categoryKey: "ENGINE.ENGINE_OIL", intervalMonths: 24 },
    };
    for (const client of [driver, viewer]) {
      expect(await code(client, "get_loan", { id })).toBe("FORBIDDEN");
      expect(await code(client, "list_loans", { vehicleId: car.id })).toBe("FORBIDDEN");
      expect(await code(client, "create_loan", { loan: loan() })).toBe("FORBIDDEN");
      expect(await code(client, "delete_loan", { id })).toBe("FORBIDDEN");
    }
    const { id: own } = await ok<{ id: string }>("create_maintenance_schedule", schedule, driver);
    expect(await code(viewer, "create_maintenance_schedule", schedule)).toBe("FORBIDDEN");
    const theirs = await ok<{ id: string }>("create_maintenance_schedule", schedule);
    const remove = (scheduleId: string) => ({ vehicleId: car.id, id: scheduleId });
    expect(await code(driver, "delete_maintenance_schedule", remove(theirs.id))).toBe("FORBIDDEN");
    await ok("delete_maintenance_schedule", remove(own), driver);
  }, 30_000);
});
