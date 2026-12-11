/**
 * What an offline device's replayed writes need from the API (docs/architecture/offline.md §6,
 * api-conventions.md §8): a create sent again returns the record it made, never a second one or
 * someone else's; a deleted record isn't brought back (410); `If-Match` refuses an edit or delete
 * of a record changed since (412); an outdated web build is told to reload (426). Through the real
 * HTTP pipeline and database (docker compose up -d).
 */
import { randomUUID } from "node:crypto";

import {
  addDays,
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type Expense,
  type FuelEntry,
  todayIn,
  type Vehicle,
  type VehicleDocument,
} from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { seedSystemExpenseCategories } from "@/modules/expenses/expense-categories.seed";
import { StorageSweepService } from "@/storage/storage-sweep.service";

import { signUp } from "./support/accounts";

// Read when AppModule is imported, so it's set before the imports run.
vi.hoisted(() => {
  process.env.MIN_WEB_CLIENT = "2026-12-01T00:00:00.000Z";
});

const DOMAIN = "offline-sync.e2e.automate.test";
const PASSWORD = "Drive2026safe";

describe("Offline sync support (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const today = todayIn("Asia/Kolkata", new Date());

  const api = (token: string) => {
    const call = (method: "get" | "post" | "patch" | "delete", url: string) =>
      request(app.getHttpServer())[method](`/api/v1${url}`).auth(token, { type: "bearer" });
    return {
      get: (url: string) => call("get", url),
      post: (url: string, body: object, version?: string) => {
        const req = call("post", url);
        return (version === undefined ? req : req.set("If-Match", version)).send(body);
      },
      patch: (url: string, body: object, version?: string) => {
        const req = call("patch", url);
        return (version === undefined ? req : req.set("If-Match", version)).send(body);
      },
      delete: (url: string, version?: string) => {
        const req = call("delete", url);
        return version === undefined ? req : req.set("If-Match", version);
      },
    };
  };
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;
  const errorOf = (res: request.Response) => res.body as ApiErrorResponse;
  const versionOf = (row: { updatedAt: string }) => `"${row.updatedAt}"`;

  async function account() {
    const email = `sync-${randomUUID()}@${DOMAIN}`;
    const session = await signUp(app, {
      name: "Arjun Mehta",
      email,
      password: PASSWORD,
      acceptedTerms: true,
    });
    return { token: session.session.accessToken, userId: session.session.user.id };
  }
  const vehicleBody = (id?: string) => ({
    ...(id && { id }),
    make: "Maruti Suzuki",
    model: "Victoris",
    manufacturingYear: 2025,
    category: "SUV",
    registrationNumber: `HR26OS${Math.floor(1000 + Math.random() * 8999)}`,
    fuelType: "PETROL",
    transmission: "MANUAL",
    ownershipType: "OWNED",
    odometerKm: 8000,
  });
  const fillBody = (id: string, km: number) => ({
    id,
    filledAt: new Date(`${addDays(today, -1)}T09:00:00+05:30`).toISOString(),
    odometerKm: km,
    fuelType: "PETROL",
    quantity: "30",
    pricePerUnit: "104.32",
    totalAmount: "3129.60",
    isFullTank: true,
  });

  let owner: ReturnType<typeof api>;
  let ownerId: string;
  let car: Vehicle;
  let bike: Vehicle;
  let toll: { categoryId: string; subcategoryId: string };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      bufferLogs: true,
    });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await seedSystemExpenseCategories(prisma);
    const categories = await prisma.expenseCategory.findMany({ where: { userId: null } });
    const idOf = (key: string) => categories.find((row) => row.key === key)!.id;
    toll = { categoryId: idOf("DAILY_USAGE"), subcategoryId: idOf("DAILY_USAGE.TOLL") };

    const signedIn = await account();
    owner = api(signedIn.token);
    ownerId = signedIn.userId;
    car = dataOf<Vehicle>(await owner.post("/vehicles", vehicleBody()).expect(201));
    bike = dataOf<Vehicle>(await owner.post("/vehicles", vehicleBody()).expect(201));
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  describe("a create sent again", () => {
    it("returns the vehicle it made, before the plate check", async () => {
      const body = vehicleBody(randomUUID());
      const first = dataOf<Vehicle>(await owner.post("/vehicles", body).expect(201));
      const again = dataOf<Vehicle>(await owner.post("/vehicles", body).expect(201));
      expect(again.id).toBe(body.id);
      expect(again).toEqual(first);
      expect(await prisma.vehicle.count({ where: { id: body.id } })).toBe(1);
    });

    it("returns the fill-up it made, only under the same vehicle", async () => {
      const body = fillBody(randomUUID(), 8300);
      const first = dataOf<FuelEntry>(
        await owner.post(`/vehicles/${car.id}/fuel-entries`, body).expect(201),
      );
      const again = dataOf<FuelEntry>(
        await owner.post(`/vehicles/${car.id}/fuel-entries`, body).expect(201),
      );
      expect(again).toEqual(first);
      expect(await prisma.fuelEntry.count({ where: { id: body.id } })).toBe(1);
      // Its linked expense isn't made twice either.
      expect(await prisma.expense.count({ where: { sourceId: body.id } })).toBe(1);

      const elsewhere = await owner.post(`/vehicles/${bike.id}/fuel-entries`, body).expect(409);
      expect(errorOf(elsewhere).error.code).toBe("CONFLICT");
    });

    it("returns the document it made (new: documents take a client id)", async () => {
      const body = {
        id: randomUUID(),
        vehicleId: car.id,
        type: "INSURANCE",
        name: "Motor insurance",
      };
      const first = dataOf<VehicleDocument>(await owner.post("/documents", body).expect(201));
      expect(first.id).toBe(body.id);
      await owner.post("/documents", body).expect(201);
      expect(await prisma.document.count({ where: { id: body.id } })).toBe(1);
      // Same id, other vehicle: not the same document.
      await owner.post("/documents", { ...body, vehicleId: bike.id }).expect(409);
    });

    it("never answers with another account's record", async () => {
      const mine = vehicleBody(randomUUID());
      await owner.post("/vehicles", mine).expect(201);
      const someoneElse = api((await account()).token);
      const res = await someoneElse
        .post("/vehicles", { ...vehicleBody(), id: mine.id })
        .expect(409);
      expect(errorOf(res).error.code).toBe("CONFLICT");
      expect(JSON.stringify(res.body)).not.toContain(mine.registrationNumber.slice(-4));
      expect((await someoneElse.get("/vehicles").expect(200)).body).toMatchObject({ data: [] });
    });
  });

  describe("a record deleted since", () => {
    it("isn't brought back by its create sent again (410)", async () => {
      const body = fillBody(randomUUID(), 8600);
      await owner.post(`/vehicles/${car.id}/fuel-entries`, body).expect(201);
      await owner.delete(`/vehicles/${car.id}/fuel-entries/${body.id}`).expect(204);
      const res = await owner.post(`/vehicles/${car.id}/fuel-entries`, body).expect(410);
      expect(errorOf(res).error.code).toBe("RECORD_DELETED");
      expect(await prisma.fuelEntry.count({ where: { id: body.id } })).toBe(0);
    });

    it("is remembered when it went with its vehicle", async () => {
      const id = randomUUID();
      const vehicle = vehicleBody(id);
      await owner.post("/vehicles", vehicle).expect(201);
      const fill = fillBody(randomUUID(), 8400);
      await owner.post(`/vehicles/${id}/fuel-entries`, fill).expect(201);
      await owner.delete(`/vehicles/${id}`).expect(204);

      const kept = await prisma.syncTombstone.findMany({
        where: { userId: ownerId, recordId: { in: [id, fill.id] } },
      });
      expect(kept.map((row) => row.entity).sort()).toEqual(["fuel_entries", "vehicles"]);
      expect(errorOf(await owner.post("/vehicles", vehicle).expect(410)).error.code).toBe(
        "RECORD_DELETED",
      );
    });

    it("a delete sent again is 404, which the device counts as done", async () => {
      const doc = { id: randomUUID(), type: "DRIVING_LICENCE", name: "Licence" };
      await owner.post("/documents", doc).expect(201);
      await owner.delete(`/documents/${doc.id}`).expect(204);
      await owner.delete(`/documents/${doc.id}`).expect(404);
    });
  });

  describe("If-Match", () => {
    async function expense() {
      return dataOf<Expense>(
        await owner
          .post("/expenses", {
            ...toll,
            allocation: { mode: "single", vehicleId: car.id },
            paymentMethod: "UPI",
            title: "Delhi–Jaipur Expressway",
            amount: "640",
            date: addDays(today, -3),
          })
          .expect(201),
      );
    }

    it("edits when the record is as the device last saw it", async () => {
      const row = await expense();
      const edited = dataOf<Expense>(
        await owner.patch(`/expenses/${row.id}`, { amount: "650" }, versionOf(row)).expect(200),
      );
      expect(edited.amount).toBe("650.00");
      expect(edited.updatedAt > row.updatedAt).toBe(true);
    });

    it("refuses an edit of a record changed since (412), changing nothing", async () => {
      const row = await expense();
      await owner.patch(`/expenses/${row.id}`, { amount: "700" }).expect(200);
      const res = await owner
        .patch(`/expenses/${row.id}`, { amount: "650" }, versionOf(row))
        .expect(412);
      expect(errorOf(res).error.code).toBe("RECORD_CHANGED");
      expect(res.body).not.toHaveProperty("data");
      const now = dataOf<Expense>(await owner.get(`/expenses/${row.id}`).expect(200));
      expect(now.amount).toBe("700.00");
    });

    it("refuses a delete of a record changed since (412), keeping it", async () => {
      const row = await expense();
      await owner.patch(`/expenses/${row.id}`, { title: "Toll" }).expect(200);
      await owner.delete(`/expenses/${row.id}`, versionOf(row)).expect(412);
      const now = dataOf<Expense>(await owner.get(`/expenses/${row.id}`).expect(200));
      await owner.delete(`/expenses/${row.id}`, versionOf(now)).expect(204);
    });

    it("checks a vehicle's delete too, which takes its records with it", async () => {
      const vehicle = dataOf<Vehicle>(await owner.post("/vehicles", vehicleBody()).expect(201));
      await owner.patch(`/vehicles/${vehicle.id}`, { colour: "Nexa Blue" }).expect(200);
      await owner.delete(`/vehicles/${vehicle.id}`, versionOf(vehicle)).expect(412);
      await owner.get(`/vehicles/${vehicle.id}`).expect(200);
    });

    it("checks nothing without the header, and refuses one that isn't a version (400)", async () => {
      const row = await expense();
      await owner.patch(`/expenses/${row.id}`, { amount: "660" }).expect(200);
      await owner.patch(`/expenses/${row.id}`, { amount: "670" }).expect(200);
      for (const bad of ["*", row.updatedAt, '"yesterday"', 'W/"1"']) {
        await owner.patch(`/expenses/${row.id}`, { amount: "680" }, bad).expect(400);
      }
    });

    it("covers schedules, inspections and reminders; a reminder's done can't skip a date", async () => {
      type Row = { id: string; updatedAt: string };
      const schedules = `/vehicles/${car.id}/maintenance-schedules`;
      const schedule = dataOf<Row>(
        await owner
          .post(schedules, {
            name: "Engine oil & filter",
            categoryKey: "ENGINE.ENGINE_OIL",
            intervalKm: "10,000",
            intervalMonths: 12,
          })
          .expect(201),
      );
      await owner.patch(`${schedules}/${schedule.id}`, { intervalMonths: 6 }).expect(200);
      await owner
        .patch(`${schedules}/${schedule.id}`, { intervalMonths: 9 }, versionOf(schedule))
        .expect(412);
      await owner.delete(`${schedules}/${schedule.id}`, versionOf(schedule)).expect(412);

      const inspections = `/vehicles/${car.id}/inspections`;
      const inspection = dataOf<Row>(
        await owner
          .post(inspections, {
            kind: "SELF_CHECK",
            templateKey: "MONTHLY",
            title: "Monthly check",
            date: today,
            items: [{ area: "TYRES", label: "Tyre pressure", condition: "GOOD" }],
          })
          .expect(201),
      );
      await owner.patch(`${inspections}/${inspection.id}`, { title: "Tyre check" }).expect(200);
      await owner
        .patch(`${inspections}/${inspection.id}`, { title: "Old" }, versionOf(inspection))
        .expect(412);
      await owner.delete(`${inspections}/${inspection.id}`, versionOf(inspection)).expect(412);
      const now = dataOf<Row>(await owner.get(`${inspections}/${inspection.id}`).expect(200));
      await owner.delete(`${inspections}/${inspection.id}`, versionOf(now)).expect(204);

      const reminder = dataOf<Row & { dueDate: string }>(
        await owner
          .post("/reminders", {
            title: "Renew FASTag KYC",
            dueDate: addDays(today, 1),
            remindDaysBefore: 1,
            repeat: "MONTHLY",
          })
          .expect(201),
      );
      // "Done" names its date: sent again (a lost answer), it doesn't move the date twice.
      const occurrence = { dueDate: reminder.dueDate };
      const done = dataOf<Row & { dueDate: string }>(
        await owner.post(`/reminders/${reminder.id}/done`, occurrence).expect(200),
      );
      expect(done.dueDate > reminder.dueDate).toBe(true);
      await owner.post(`/reminders/${reminder.id}/done`, occurrence).expect(200);
      await owner
        .patch(`/reminders/${reminder.id}`, { title: "KYC" }, versionOf(reminder))
        .expect(412);
      await owner.delete(`/reminders/${reminder.id}`, versionOf(reminder)).expect(412);
      const after = dataOf<Row & { dueDate: string }>(
        await owner.get(`/reminders/${reminder.id}`).expect(200),
      );
      expect(after.dueDate).toBe(done.dueDate);
      await owner.delete(`/reminders/${reminder.id}`, versionOf(after)).expect(204);
    });

    it("leaves another account's record a 404, whatever the version", async () => {
      const row = await expense();
      const someoneElse = api((await account()).token);
      await someoneElse.patch(`/expenses/${row.id}`, { amount: "1" }, versionOf(row)).expect(404);
      await someoneElse.delete(`/expenses/${row.id}`, '"2020-01-01T00:00:00.000Z"').expect(404);
    });
  });

  describe("every other area an offline device writes to", () => {
    const sendTwice = async (url: string, body: object) => {
      const first = await owner.post(url, body);
      const again = await owner.post(url, body);
      return { first, again };
    };

    it("records budgets, recurring payments, loans and rate changes once, and versions their edits", async () => {
      const budget = { id: randomUUID(), vehicleId: car.id, amount: "9000" };
      const budgets = await sendTwice("/expense-budgets", budget);
      expect(budgets.first.status).toBe(201);
      expect(dataOf<{ id: string }>(budgets.again).id).toBe(budget.id);
      const made = dataOf<{ id: string; updatedAt: string }>(budgets.first);
      await owner
        .patch(`/expense-budgets/${made.id}`, { amount: "9500" }, versionOf(made))
        .expect(200);
      expect(
        errorOf(
          await owner
            .patch(`/expense-budgets/${made.id}`, { amount: "1" }, versionOf(made))
            .expect(412),
        ).error.code,
      ).toBe("RECORD_CHANGED");
      await owner.delete(`/expense-budgets/${made.id}`).expect(204);
      await owner.post("/expense-budgets", budget).expect(410);

      const schedule = {
        id: randomUUID(),
        vehicleId: bike.id,
        title: "Society parking pass",
        amount: "1500",
        categoryId: toll.categoryId,
        subcategoryId: toll.subcategoryId,
        every: 1,
        unit: "MONTH",
        startDate: addDays(today, -40),
      };
      const recurring = await sendTwice("/recurring-expenses", schedule);
      expect(recurring.first.status).toBe(201);
      expect(dataOf<{ id: string }>(recurring.again).id).toBe(schedule.id);
      const due = addDays(today, -40);
      const pay = `/recurring-expenses/${schedule.id}/payments/${due}/pay`;
      const paid = dataOf<{ expenseId: string }>(
        await owner.post(pay, { date: today }).expect(200),
      );
      expect(
        dataOf<{ expenseId: string }>(await owner.post(pay, { date: today }).expect(200)).expenseId,
      ).toBe(paid.expenseId);
      await owner.post(`/recurring-expenses/${schedule.id}/cancel`, {}).expect(200);
      await owner.post(`/recurring-expenses/${schedule.id}/cancel`, {}).expect(200);

      const loan = {
        id: randomUUID(),
        vehicleId: car.id,
        lender: "HDFC Bank",
        principal: "800000",
        annualRate: "9",
        tenureMonths: 60,
        firstEmiDate: addDays(today, 20),
      };
      const loans = await sendTwice("/vehicle-loans", loan);
      expect(loans.first.status).toBe(201);
      expect(dataOf<{ id: string }>(loans.again).id).toBe(loan.id);
      const change = { id: randomUUID(), effectiveFrom: addDays(today, 90), annualRate: "9.5" };
      await owner.post(`/vehicle-loans/${loan.id}/rate-changes`, change).expect(201);
      const twice = dataOf<{ rateChanges: unknown[] }>(
        await owner.post(`/vehicle-loans/${loan.id}/rate-changes`, change).expect(201),
      );
      expect(twice.rateChanges).toHaveLength(1);

      const category = {
        id: randomUUID(),
        name: `Valet ${randomUUID().slice(0, 6)}`,
        icon: "car",
        costClass: "OPERATING",
      };
      const categories = await sendTwice("/expense-categories", category);
      expect(categories.first.status).toBe(201);
      expect(dataOf<{ id: string }>(categories.again).id).toBe(category.id);
    });

    it("records workshops, parts and their inspections once, and versions their edits", async () => {
      const workshop = {
        id: randomUUID(),
        name: `Sharma Tyres ${randomUUID().slice(0, 6)}`,
        type: "TYRES",
      };
      const workshops = await sendTwice("/maintenance-providers", workshop);
      expect(workshops.first.status).toBe(201);
      const shop = dataOf<{ id: string; updatedAt: string }>(workshops.again);
      expect(shop.id).toBe(workshop.id);
      await owner
        .patch(`/maintenance-providers/${shop.id}`, { city: "Pune" }, versionOf(shop))
        .expect(200);
      await owner.delete(`/maintenance-providers/${shop.id}`, versionOf(shop)).expect(412);

      const parts = `/vehicles/${car.id}/components`;
      const battery = {
        id: randomUUID(),
        kind: "BATTERY",
        name: "12V battery",
        installedAt: addDays(today, -300),
        installedKm: 1020,
      };
      const part = dataOf<{ id: string; updatedAt: string }>(
        await owner.post(parts, battery).expect(201),
      );
      const check = { id: randomUUID(), date: today, odometerKm: 8000, condition: "GOOD" };
      await owner.post(`${parts}/${part.id}/inspect`, check).expect(200);
      await owner.post(`${parts}/${part.id}/inspect`, check).expect(200);
      const events = await prisma.componentEvent.count({
        where: { componentId: part.id, type: "INSPECTED" },
      });
      expect(events).toBe(1);
      const removal = { date: today, odometerKm: 8000 };
      await owner.post(`${parts}/${part.id}/remove`, removal).expect(200);
      await owner.post(`${parts}/${part.id}/remove`, removal).expect(200);
    });

    it("versions trip plans, marks one done once, and adds trip types and refunds once", async () => {
      const types = dataOf<{ id: string; key: string | null }[]>(
        await owner.get("/trip-categories?pageSize=100").expect(200),
      );
      const plan = {
        id: randomUUID(),
        vehicleId: car.id,
        categoryId: types.find((type) => type.key === "ROAD_TRIP")!.id,
        date: addDays(today, 10),
        plannedDistanceKm: "500",
      };
      const made = dataOf<{ id: string; updatedAt: string }>(
        await owner.post("/trip-plans", plan).expect(201),
      );
      await owner.patch(`/trip-plans/${made.id}`, { title: "Goa" }, versionOf(made)).expect(200);
      await owner.delete(`/trip-plans/${made.id}`, versionOf(made)).expect(412);
      await owner.post(`/trip-plans/${made.id}/cancel`, {}).expect(200);
      await owner.post(`/trip-plans/${made.id}/cancel`, {}).expect(200);
      await owner.post(`/trip-plans/${made.id}/restore`, {}).expect(200);
      const done = { method: "DISTANCE", date: today, distanceKm: "480" };
      const trip = dataOf<{ id: string }>(
        await owner.post(`/trip-plans/${made.id}/complete`, done).expect(200),
      );
      expect(
        dataOf<{ id: string }>(
          await owner.post(`/trip-plans/${made.id}/complete`, done).expect(200),
        ).id,
      ).toBe(trip.id);

      const type = { id: randomUUID(), name: `Pilgrimage ${randomUUID().slice(0, 6)}` };
      const typesTwice = await sendTwice("/trip-categories", type);
      expect(typesTwice.first.status).toBe(201);
      expect(dataOf<{ id: string }>(typesTwice.again).id).toBe(type.id);

      await owner.post("/trips/bulk", { action: "delete", ids: [trip.id] }).expect(200);
      await owner.post("/trips/bulk", { action: "delete", ids: [trip.id] }).expect(200);
      await owner.post("/trips/bulk", { action: "delete", ids: [randomUUID()] }).expect(404);

      const expense = dataOf<Expense>(
        await owner
          .post("/expenses", {
            ...toll,
            allocation: { mode: "single", vehicleId: car.id },
            paymentMethod: "UPI",
            title: "Toll",
            amount: "500",
            date: today,
          })
          .expect(201),
      );
      const refund = { id: randomUUID(), amount: "100", date: today, reason: "REFUND" };
      await owner.post(`/expenses/${expense.id}/refunds`, refund).expect(201);
      await owner.post(`/expenses/${expense.id}/refunds`, refund).expect(201);
      expect(await prisma.expense.count({ where: { refundOfId: expense.id } })).toBe(1);
    });
  });

  it("tells a web build older than MIN_WEB_CLIENT to reload (426); others are served", async () => {
    const old = await request(app.getHttpServer())
      .get("/api/v1/vehicles")
      .set("X-AutoMate-Client", "2026-11-30T23:59:59.000Z")
      .expect(426);
    expect(errorOf(old).error.code).toBe("CLIENT_OUTDATED");
    // Before the sign-in check: a signed-out old tab is told to reload, not to sign in.
    await request(app.getHttpServer())
      .get("/api/v1/vehicles")
      .set("X-AutoMate-Client", "2026-12-01T00:00:00.000Z")
      .expect(401);
    await owner.get("/vehicles").set("X-AutoMate-Client", "2026-12-10T08:00:00.000Z").expect(200);
    await owner.get("/vehicles").set("X-AutoMate-Client", "dev").expect(200);
    await owner.get("/vehicles").expect(200);
  });

  it("forgets deleted ids after 90 days, and with the account", async () => {
    const { token, userId } = await account();
    const other = api(token);
    const vehicle = dataOf<Vehicle>(await other.post("/vehicles", vehicleBody()).expect(201));
    const fill = fillBody(randomUUID(), 8300);
    await other.post(`/vehicles/${vehicle.id}/fuel-entries`, fill).expect(201);
    await other.delete(`/vehicles/${vehicle.id}/fuel-entries/${fill.id}`).expect(204);
    const old = randomUUID();
    await prisma.syncTombstone.create({
      data: {
        userId,
        recordId: old,
        entity: "fuel_entries",
        deletedAt: new Date(Date.now() - 91 * 86_400_000),
      },
    });

    await app.get(StorageSweepService).run();
    const left = await prisma.syncTombstone.findMany({ where: { userId } });
    // The fill-up and its linked expense (deleted with it); not the 91-day-old one.
    expect(left.map((row) => row.entity).sort()).toEqual(["expenses", "fuel_entries"]);
    expect(left.map((row) => row.recordId)).toContain(fill.id);

    await other.post("/users/me/delete", { password: PASSWORD, confirm: "DELETE" }).expect(204);
    expect(await prisma.syncTombstone.count({ where: { userId } })).toBe(0);
  });
});
