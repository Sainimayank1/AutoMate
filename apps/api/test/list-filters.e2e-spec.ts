/**
 * The list filters the web applies to its offline copies (packages/shared common/list-filters.ts,
 * docs/architecture/offline.md §5) against the API: for each filter combination, the API's rows
 * and the shared rules' rows from the unfiltered list must be the same, in the same order.
 * Through the real HTTP pipeline and database (docker compose up -d).
 */
import { randomUUID } from "node:crypto";

import {
  addDays,
  type ApiSuccessResponse,
  documentListQuerySchema,
  type Expense,
  expenseListQuerySchema,
  filterDocuments,
  filterExpenses,
  filterServiceRecords,
  filterTrips,
  type FuelEntry,
  fuelEntryListQuerySchema,
  matchesFuelEntry,
  type PageMeta,
  pageOf,
  type ServiceRecord,
  serviceRecordListQuerySchema,
  type ServiceRecordSummary,
  summarizeServiceRecords,
  summarizeTrips,
  todayIn,
  type Trip,
  type TripCategory,
  tripListQuerySchema,
  type TripSummary,
  type Vehicle,
  type VehicleDocument,
} from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { seedSystemExpenseCategories } from "@/modules/expenses/expense-categories.seed";

import { signUp } from "./support/accounts";

const DOMAIN = "list-filters.e2e.automate.test";
type Query = Record<string, string | number>;

describe("List filters shared with the web (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  let car: Vehicle;
  let bike: Vehicle;
  const categories = new Map<string, string>();
  const tripTypes = new Map<string, string>();
  const today = todayIn("Asia/Kolkata", new Date());
  const day = (offset: number) => addDays(today, offset);

  const get = (url: string) =>
    request(app.getHttpServer()).get(url).auth(token, { type: "bearer" }).expect(200);
  const post = async <T>(url: string, body: object) =>
    (
      (
        await request(app.getHttpServer())
          .post(`/api/v1${url}`)
          .auth(token, { type: "bearer" })
          .send(body)
          .expect(201)
      ).body as ApiSuccessResponse<T>
    ).data;
  const url = (path: string, query: Query) =>
    `/api/v1${path}?${new URLSearchParams(Object.entries(query).map(([k, v]): [string, string] => [k, String(v)])).toString()}`;
  /** The API's rows, every page. */
  async function served<T>(path: string, query: Query = {}): Promise<T[]> {
    const rows: T[] = [];
    for (let page = 1; ; page++) {
      const res = await get(url(path, { ...query, page, pageSize: 100 }));
      const { data, meta } = res.body as ApiSuccessResponse<T[], PageMeta>;
      rows.push(...data);
      if (page >= meta!.totalPages) return rows;
    }
  }
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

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
    for (const row of await prisma.expenseCategory.findMany({ where: { userId: null } })) {
      categories.set(row.key!, row.id);
    }
    const session = await signUp(app, {
      name: "Arjun Mehta",
      email: `lists-${randomUUID()}@${DOMAIN}`,
      password: "Drive2026safe",
      acceptedTerms: true,
    });
    token = session.session.accessToken;
    for (const type of await served<TripCategory>("/trip-categories")) {
      if (type.key) tripTypes.set(type.key, type.id);
    }

    const vehicle = (model: string, category: string) =>
      post<Vehicle>("/vehicles", {
        make: "Maruti Suzuki",
        model,
        manufacturingYear: 2025,
        category,
        registrationNumber: `HR26LF${Math.floor(1000 + Math.random() * 8999)}`,
        fuelType: "PETROL",
        transmission: "MANUAL",
        ownershipType: "OWNED",
        odometerKm: 8000,
      });
    car = await vehicle("Victoris", "SUV");
    bike = await vehicle("Access", "HATCHBACK");

    // Fill-ups (their linked expenses join the expense list).
    const fill = (offset: number, km: number, litres: string, rate: string, extra: object) =>
      post(`/vehicles/${car.id}/fuel-entries`, {
        filledAt: new Date(`${day(offset)}T09:00:00+05:30`).toISOString(),
        odometerKm: km,
        fuelType: "PETROL",
        quantity: litres,
        pricePerUnit: rate,
        totalAmount: (Number(litres) * Number(rate)).toFixed(2),
        isFullTank: true,
        ...extra,
      });
    await fill(-20, 8300, "30", "104.32", {
      stationName: "Indian Oil, Sohna Road",
      notes: "Highway trip",
    });
    await fill(-15, 8600, "20", "104.32", {
      stationName: "HP, Golf Course Road",
      isFullTank: false,
    });
    await fill(-10, 8900, "25", "104.50", { stationName: "Shell Gurugram", notes: "Weekend" });
    await fill(-5, 9100, "10", "105", {
      location: "Jaipur",
      notes: "indian oil outlet",
      isFullTank: false,
    });

    // Expenses: ties on amount and date, a subcategory-less one, a literal "%".
    const expense = (vehicleId: string, values: object) =>
      post("/expenses", {
        allocation: { mode: "single", vehicleId },
        paymentMethod: "UPI",
        ...values,
      });
    const toll = {
      categoryId: categories.get("DAILY_USAGE"),
      subcategoryId: categories.get("DAILY_USAGE.TOLL"),
    };
    await expense(car.id, {
      ...toll,
      title: "Delhi–Jaipur Expressway",
      amount: "640",
      date: day(-12),
    });
    await expense(car.id, {
      categoryId: categories.get("OTHER"),
      subcategoryId: categories.get("OTHER.MISC"),
      title: "Car wash",
      vendor: "Sparkle Wash",
      amount: "640",
      date: day(-12),
      paymentMethod: "CASH",
    });
    await expense(car.id, {
      ...toll,
      title: "FASTag recharge",
      vendor: "Paytm",
      amount: "1000",
      date: day(-3),
      notes: "monthly",
    });
    await expense(bike.id, {
      categoryId: categories.get("OTHER"),
      title: "Bike wash 50%_off",
      amount: "120.50",
      date: day(-1),
      description: "100% clean",
    });

    // Service records: same day with and without a reading, a part number, a workshop.
    const records = `/vehicles/${car.id}/service-records`;
    await post(records, {
      type: "ROUTINE_SERVICE",
      title: "2nd free periodic service",
      categoryKey: "GENERAL.PERIODIC_SERVICE",
      serviceDate: day(-9),
      odometerKm: 8950,
      providerName: "Maruti Arena Service, Gurugram",
      technician: "Ravi",
      labourAmount: "1200",
      partsAmount: "4800",
      items: [{ name: "Engine oil 0W-20", partNumber: "99000M24120" }],
    });
    await post(records, {
      type: "REPAIR",
      title: "Front pads",
      categoryKey: "BRAKES.BRAKE_PADS",
      serviceDate: day(-9),
      providerName: "Bosch Car Service",
      labourAmount: "500",
    });
    await post(records, {
      type: "ROUTINE_SERVICE",
      title: "Tyre rotation",
      categoryKey: "TYRES.ROTATION",
      serviceDate: day(-2),
      odometerKm: 9200,
      items: [{ name: "Rotation" }],
    });

    // Trips: two on one day (with and without a start time), a tie on distance.
    const trip = (values: object) =>
      post("/trips", { categoryId: tripTypes.get("ROAD_TRIP"), method: "ODOMETER", ...values });
    await trip({
      vehicleId: bike.id,
      date: day(-5),
      startTime: "06:10",
      startKm: 8100,
      endKm: 8368,
      origin: "Gurugram",
      destination: "Jaipur",
    });
    await trip({
      vehicleId: bike.id,
      date: day(-5),
      startKm: 8400,
      endKm: 8420,
      title: "Fort visit",
      origin: "Jaipur",
      destination: "Amber Fort",
    });
    await trip({
      vehicleId: car.id,
      method: "DISTANCE",
      categoryId: tripTypes.get("COMMUTE"),
      date: day(-1),
      distanceKm: "268",
      notes: "Office in Jaipur",
    });

    // Documents: every state, one without a vehicle, names that sort differently by case.
    const paper = (values: object) => post("/documents", values);
    await paper({
      vehicleId: car.id,
      type: "INSURANCE",
      name: "Motor insurance",
      number: "POL-123",
      issuer: "ICICI Lombard",
      expiryDate: day(200),
    });
    await paper({ vehicleId: car.id, type: "OTHER", name: "insurance copy", expiryDate: day(200) });
    await paper({ vehicleId: car.id, type: "PUC", name: "PUC certificate", expiryDate: day(10) });
    await paper({
      vehicleId: car.id,
      type: "ROADSIDE_ASSISTANCE",
      name: "Roadside assist",
      expiryDate: day(-3),
    });
    await paper({ vehicleId: bike.id, type: "REGISTRATION", name: "RC" });
    await paper({
      type: "DRIVING_LICENCE",
      name: "Driving licence",
      issuer: "RTO Gurugram",
      expiryDate: day(10),
    });
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  it("fuel: the server uses the shared rule itself", async () => {
    const path = `/vehicles/${car.id}/fuel-entries`;
    const copy = await served<FuelEntry>(path);
    expect(copy).toHaveLength(4);
    const queries: Query[] = [
      { tank: "full" },
      { tank: "partial" },
      { search: "INDIAN" },
      { search: "golf" },
      { tank: "full", search: "shell" },
    ];
    for (const query of queries) {
      const local = copy.filter((entry) =>
        matchesFuelEntry(entry, fuelEntryListQuerySchema.parse(query)),
      );
      expect(ids(local), JSON.stringify(query)).toEqual(ids(await served(path, query)));
    }
  });

  it("expenses", async () => {
    const copy = await served<Expense>("/expenses");
    expect(copy).toHaveLength(10); // 4 entered, 4 fill-ups, 2 service records
    const queries: Query[] = [
      {},
      { vehicleId: car.id },
      { categoryId: categories.get("DAILY_USAGE")! },
      { categoryId: categories.get("DAILY_USAGE.TOLL")! },
      { source: "FUEL" },
      { source: "MAINTENANCE" },
      { source: "MANUAL", paymentMethod: "UPI" },
      { kind: "EXPENSE" },
      { from: day(-12), to: day(-3) },
      { minAmount: "640", maxAmount: "2086.40" },
      { search: "wash" },
      { search: "%" },
      { search: "jaipur" },
      { sort: "date_asc" },
      { sort: "amount_desc" },
      { sort: "amount_asc", vehicleId: car.id },
    ];
    for (const query of queries) {
      const local = filterExpenses(copy, expenseListQuerySchema.parse(query));
      expect(ids(local), JSON.stringify(query)).toEqual(ids(await served("/expenses", query)));
    }
    // A page, meta included.
    const page = await get(url("/expenses", { sort: "amount_desc", page: 2, pageSize: 3 }));
    const local = pageOf(
      filterExpenses(copy, expenseListQuerySchema.parse({ sort: "amount_desc" })),
      { page: 2, pageSize: 3 },
    );
    expect(ids(local.items)).toEqual(ids((page.body as ApiSuccessResponse<Expense[]>).data));
    expect(local.meta).toEqual((page.body as ApiSuccessResponse<unknown, PageMeta>).meta);
  });

  it("service records, with their summary", async () => {
    const path = `/vehicles/${car.id}/service-records`;
    const copy = await served<ServiceRecord>(path);
    expect(copy).toHaveLength(3);
    const workshop = copy.find((record) => record.provider?.name.startsWith("Bosch"))!.provider!.id;
    const queries: Query[] = [
      {},
      { search: "oil" },
      { search: "BOSCH" },
      { search: "ravi" },
      { search: "%" },
      { search: "99000" },
      { search: "brake" },
      { group: "BRAKES" },
      { type: "ROUTINE_SERVICE" },
      { from: day(-9), to: day(-9) },
      { minAmount: "1" },
      { maxAmount: "600" },
      { minKm: 8900 },
      { maxKm: 9000 },
      { providerId: workshop },
    ];
    for (const query of queries) {
      const local = filterServiceRecords(copy, serviceRecordListQuerySchema.parse(query));
      expect(ids(local), JSON.stringify(query)).toEqual(ids(await served(path, query)));
      const summary = (await get(url(`${path}/summary`, query)))
        .body as ApiSuccessResponse<ServiceRecordSummary>;
      expect(summarizeServiceRecords(local), JSON.stringify(query)).toEqual(summary.data);
    }
  });

  it("trips, with their summary", async () => {
    const copy = await served<Trip>("/trips");
    expect(copy).toHaveLength(3);
    const queries: Query[] = [
      {},
      { vehicleId: bike.id },
      { search: "JAIPUR" },
      { search: "%" },
      { origin: "gur" },
      { destination: "fort" },
      { minKm: "100" },
      { maxKm: "20" },
      { categoryId: tripTypes.get("COMMUTE")! },
      { method: "DISTANCE" },
      { from: day(-5), to: day(-5) },
      { sort: "oldest" },
      { sort: "longest" },
      { sort: "shortest" },
    ];
    for (const query of queries) {
      const { sort, page: _page, pageSize: _size, ...filters } = tripListQuerySchema.parse(query);
      const local = filterTrips(copy, filters, sort);
      expect(ids(local), JSON.stringify(query)).toEqual(ids(await served("/trips", query)));
      const { sort: _order, ...summaryQuery } = query;
      const summary = (await get(url("/trips/summary", summaryQuery)))
        .body as ApiSuccessResponse<TripSummary>;
      expect(summarizeTrips(local), JSON.stringify(query)).toEqual(summary.data);
    }
  });

  it("documents, with states worked out for today", async () => {
    const copy = await served<VehicleDocument>("/documents");
    expect(copy).toHaveLength(6);
    const queries: Query[] = [
      {},
      { vehicleId: car.id },
      { type: "INSURANCE" },
      { state: "VALID" },
      { state: "EXPIRING" },
      { state: "EXPIRED" },
      { state: "NO_EXPIRY" },
      { search: "insurance" },
      { search: "rto" },
      { search: "_" },
    ];
    for (const query of queries) {
      const local = filterDocuments(copy, documentListQuerySchema.parse(query), today);
      expect(local, JSON.stringify(query)).toEqual(await served("/documents", query));
    }
  });
});
