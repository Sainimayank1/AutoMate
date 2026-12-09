/**
 * Fuel API through the real HTTP pipeline and database (docker compose up -d).
 * Users are created under a throwaway domain and deleted afterwards (vehicles and fill-ups cascade).
 */
import { randomUUID } from "node:crypto";

import type {
  ApiErrorResponse,
  ApiSuccessResponse,
  Expense,
  FuelEntry,
  FuelLocation,
  FuelStationDetails,
  FuelSummary,
  StationCandidates,
  StationFillUp,
  StationRanking,
  StationsSummary,
  Vehicle,
} from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { seedSystemExpenseCategories } from "@/modules/expenses/expense-categories.seed";

import { signUp as registerAndVerify } from "./support/accounts";

const DOMAIN = "fuel.e2e.automate.test";
const VEHICLES = "/api/v1/vehicles";

const fillUp = {
  filledAt: "2026-11-24T08:30:00.000Z",
  odometerKm: "8,412",
  fuelType: "PETROL",
  quantity: "32.40",
  pricePerUnit: "104.32",
  totalAmount: "3,380",
  isFullTank: true,
  stationName: "IndianOil XP95",
  paymentMethod: "UPI",
};

describe("Fuel (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let arjun: string;
  let priya: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      bufferLogs: true,
    });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    // Fill-ups file their expense under the system Fuel categories (seeded on every deploy).
    await seedSystemExpenseCategories(prisma);

    const signUp = async (name: string) =>
      (
        await registerAndVerify(
          app,
          {
            name,
            email: `fuel-${randomUUID()}@${DOMAIN}`,
            password: "Drive2026safe",
            acceptedTerms: true,
          },
          {},
        )
      ).session.accessToken;
    arjun = await signUp("Arjun Mehta");
    priya = await signUp("Priya Nair");
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  const as = (token: string) => ({
    get: (url: string) => request(app.getHttpServer()).get(url).auth(token, { type: "bearer" }),
    post: (url: string, body?: object) =>
      request(app.getHttpServer()).post(url).auth(token, { type: "bearer" }).send(body),
    patch: (url: string, body: object) =>
      request(app.getHttpServer()).patch(url).auth(token, { type: "bearer" }).send(body),
    put: (url: string, body: object) =>
      request(app.getHttpServer()).put(url).auth(token, { type: "bearer" }).send(body),
    delete: (url: string) =>
      request(app.getHttpServer()).delete(url).auth(token, { type: "bearer" }),
  });
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;
  const errorOf = (res: request.Response) => (res.body as ApiErrorResponse).error;

  async function vehicle(token: string, overrides: object = {}) {
    const plate = `KA${Math.floor(10 + Math.random() * 89)}FU${Math.floor(1000 + Math.random() * 9000)}`;
    const res = await as(token)
      .post(VEHICLES, {
        make: "Maruti Suzuki",
        model: "Victoris",
        manufacturingYear: 2025,
        category: "SUV",
        registrationNumber: plate,
        fuelType: "PETROL",
        transmission: "MANUAL",
        ownershipType: "OWNED",
        odometerKm: 7000,
        ...overrides,
      })
      .expect(201);
    return dataOf<Vehicle>(res);
  }
  const entries = (vehicleId: string) => `${VEHICLES}/${vehicleId}/fuel-entries`;

  it("logs fill-ups, computes mileage across a partial fill and raises the odometer", async () => {
    const car = await vehicle(arjun);
    const first = await as(arjun)
      .post(entries(car.id), { ...fillUp, filledAt: "2026-10-26T08:00:00.000Z", odometerKm: 7490 })
      .expect(201);
    expect(dataOf<FuelEntry>(first)).toMatchObject({
      odometerKm: 7490,
      quantity: "32.400",
      pricePerUnit: "104.320",
      totalAmount: "3380.00",
      paymentMethod: "UPI",
      mileageStatus: "BASELINE",
      mileage: null,
      missedPrevious: false,
    });
    await as(arjun)
      .post(entries(car.id), {
        ...fillUp,
        filledAt: "2026-11-09T08:00:00.000Z",
        odometerKm: 7864,
        quantity: "14.2",
        totalAmount: "1481.34",
        isFullTank: false,
      })
      .expect(201);
    const last = await as(arjun).post(entries(car.id), fillUp).expect(201);
    // (8412 − 7490) km / (14.2 + 32.4) L
    expect(dataOf<FuelEntry>(last)).toMatchObject({
      mileageStatus: "CALCULATED",
      mileage: "19.79",
      distanceKm: 548,
    });

    const list = dataOf<FuelEntry[]>(await as(arjun).get(entries(car.id)).expect(200));
    expect(list.map((entry) => entry.mileageStatus)).toEqual([
      "CALCULATED",
      "ROLLED_IN",
      "BASELINE",
    ]);

    const summary = dataOf<FuelSummary>(
      await as(arjun).get(`${VEHICLES}/${car.id}/fuel-summary`).expect(200),
    );
    expect(summary).toMatchObject({ fillCount: 3, averageMileage: "19.79", mileageSequences: 1 });

    const updated = dataOf<Vehicle>(await as(arjun).get(`${VEHICLES}/${car.id}`).expect(200));
    expect(updated.odometerKm).toBe(8412);
  });

  it("keeps one odometer history: the error lands on the reading", async () => {
    const car = await vehicle(arjun);
    await as(arjun).post(entries(car.id), fillUp).expect(201);

    const lower = await as(arjun)
      .post(entries(car.id), { ...fillUp, filledAt: "2026-11-25T08:00:00.000Z", odometerKm: 8000 })
      .expect(409);
    expect(errorOf(lower).details).toEqual([
      { field: "odometerKm", message: expect.stringContaining("Lower than 8,412 km") as string },
    ]);

    const higherThanLater = await as(arjun)
      .post(entries(car.id), { ...fillUp, filledAt: "2026-11-01T08:00:00.000Z", odometerKm: 9000 })
      .expect(409);
    expect(errorOf(higherThanLater).details[0]).toMatchObject({ field: "odometerKm" });

    // Back-logging an older fill-up with an older reading is fine, and doesn't lower the vehicle.
    await as(arjun)
      .post(entries(car.id), { ...fillUp, filledAt: "2026-11-01T08:00:00.000Z", odometerKm: 7900 })
      .expect(201);
    const updated = dataOf<Vehicle>(await as(arjun).get(`${VEHICLES}/${car.id}`).expect(200));
    expect(updated.odometerKm).toBe(8412);
  });

  it("validates amounts, the fuel and the date", async () => {
    const car = await vehicle(arjun);
    const mismatch = await as(arjun)
      .post(entries(car.id), { ...fillUp, totalAmount: "4380" })
      .expect(400);
    expect(errorOf(mismatch).details).toEqual([
      // Digits only: the API validates the body before it knows the account's currency.
      { field: "totalAmount", message: "Doesn't match quantity × price (3379.97)" },
    ]);

    const wrongFuel = await as(arjun)
      .post(entries(car.id), { ...fillUp, fuelType: "DIESEL" })
      .expect(400);
    expect(errorOf(wrongFuel).details).toEqual([
      { field: "fuelType", message: expect.any(String) as string },
    ]);

    const future = await as(arjun)
      .post(entries(car.id), { ...fillUp, filledAt: "2099-01-01T00:00:00.000Z" })
      .expect(400);
    expect(errorOf(future).code).toBe("VALIDATION_ERROR");
  });

  it("lets a bi-fuel CNG car log petrol too", async () => {
    const car = await vehicle(arjun, { fuelType: "CNG" });
    await as(arjun)
      .post(entries(car.id), {
        ...fillUp,
        fuelType: "CNG",
        quantity: "8",
        pricePerUnit: "90",
        totalAmount: "720",
      })
      .expect(201);
    await as(arjun)
      .post(entries(car.id), { ...fillUp, filledAt: "2026-11-25T08:00:00.000Z", odometerKm: 8500 })
      .expect(201);
  });

  it("updates a fill-up, re-checking the merged amount and the odometer order", async () => {
    const car = await vehicle(arjun);
    const older = dataOf<FuelEntry>(
      await as(arjun)
        .post(entries(car.id), {
          ...fillUp,
          filledAt: "2026-11-01T08:00:00.000Z",
          odometerKm: 8000,
        })
        .expect(201),
    );
    await as(arjun).post(entries(car.id), fillUp).expect(201);

    const res = await as(arjun)
      .patch(`${entries(car.id)}/${older.id}`, { notes: "Highway run", stationName: "" })
      .expect(200);
    expect(dataOf<FuelEntry>(res)).toMatchObject({ notes: "Highway run", stationName: null });

    await as(arjun)
      .patch(`${entries(car.id)}/${older.id}`, { quantity: "50" })
      .expect(400);
    await as(arjun)
      .patch(`${entries(car.id)}/${older.id}`, { odometerKm: 8500 })
      .expect(409);
  });

  it("stores where the fill-up happened, as a coordinate pair", async () => {
    const car = await vehicle(arjun);
    const placed = {
      ...fillUp,
      latitude: 28.4595,
      longitude: 77.0726,
      location: "Sector 29, Gurugram, Haryana",
      locationAccuracyM: 12,
      locationCapturedAt: "2026-11-24T08:31:00.000Z",
    };
    const created = dataOf<FuelEntry>(await as(arjun).post(entries(car.id), placed).expect(201));
    expect(created).toMatchObject({
      latitude: 28.4595,
      longitude: 77.0726,
      location: "Sector 29, Gurugram, Haryana",
      locationAccuracyM: 12,
      locationCapturedAt: "2026-11-24T08:31:00.000Z",
    });

    const half = await as(arjun)
      .post(entries(car.id), {
        ...placed,
        filledAt: "2026-11-25T08:00:00.000Z",
        longitude: undefined,
      })
      .expect(400);
    expect(errorOf(half).details[0]).toMatchObject({ field: "longitude" });

    const cleared = await as(arjun)
      .patch(`${entries(car.id)}/${created.id}`, {
        latitude: null,
        longitude: null,
        location: null,
      })
      .expect(200);
    // Accuracy and capture time describe the position: they go with it.
    expect(dataOf<FuelEntry>(cleared)).toMatchObject({
      latitude: null,
      longitude: null,
      location: null,
      locationAccuracyM: null,
      locationCapturedAt: null,
    });
  });

  it("links the station the user chooses, reuses it, and corrects or removes the link", async () => {
    const car = await vehicle(arjun);
    const placed = (day: number, latitude: number) => ({
      ...fillUp,
      stationName: undefined,
      filledAt: `2026-11-${day}T08:30:00.000Z`,
      odometerKm: String(8000 + day * 100),
      latitude,
      longitude: 77.0726,
      location: "Sohna Road, Gurugram, Haryana",
      locationAccuracyM: 15,
      locationCapturedAt: `2026-11-${day}T08:32:00.000Z`,
    });
    const fill = async (day: number, latitude: number) =>
      dataOf<FuelEntry>(await as(arjun).post(entries(car.id), placed(day, latitude)).expect(201));
    const station = (id: string) => `${entries(car.id)}/${id}/station`;
    const candidates = async (id: string, openStreetMap = false) =>
      dataOf<StationCandidates>(
        await as(arjun)
          .post(`${entries(car.id)}/${id}/station-candidates`, { openStreetMap })
          .expect(200),
      );

    const first = await fill(10, 28.4225);
    expect(first).toMatchObject({ stationId: null, stationName: null });
    expect(await candidates(first.id)).toEqual({ candidates: [], openStreetMap: false });

    // A typed name stands where the fill-up was logged and becomes the fill-up's name.
    const named = dataOf<FuelEntry>(
      await as(arjun).put(station(first.id), { name: "HP Sohna Road" }).expect(200),
    );
    expect(named.stationName).toBe("HP Sohna Road");
    expect(named.stationId).not.toBeNull();

    // A later fill-up 11 m away is offered that station; nothing is linked until chosen.
    const second = await fill(12, 28.4226);
    const offered = await candidates(second.id);
    expect(offered.candidates).toEqual([
      expect.objectContaining({
        stationId: named.stationId,
        source: "USER",
        name: "HP Sohna Road",
        distanceM: 11,
        confidence: "LIKELY",
      }),
    ]);
    expect(
      dataOf<FuelEntry>(await as(arjun).get(`${entries(car.id)}/${second.id}`)).stationId,
    ).toBeNull();
    await as(arjun).put(station(second.id), { stationId: named.stationId }).expect(200);
    // The same name (any case) within 150 m is the same pump, not a duplicate.
    const third = await fill(14, 28.4227);
    expect(
      dataOf<FuelEntry>(
        await as(arjun).put(station(third.id), { name: "hp sohna road" }).expect(200),
      ).stationId,
    ).toBe(named.stationId);

    // OpenStreetMap only when asked; a pump picked twice is one station.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              elements: [
                {
                  type: "node",
                  id: 42,
                  lat: 28.4227,
                  lon: 77.0728,
                  tags: { name: "Shell Sohna Road" },
                },
              ],
            }),
          ),
        ),
      ),
    );
    try {
      const searched = await candidates(third.id, true);
      expect(searched.openStreetMap).toBe(true);
      const shell = searched.candidates.find((candidate) => candidate.sourceId === "node/42");
      expect(shell).toMatchObject({ stationId: null, source: "OSM", name: "Shell Sohna Road" });
      const pick = {
        openStreetMap: {
          sourceId: "node/42",
          name: "Shell Sohna Road",
          latitude: 28.4227,
          longitude: 77.0728,
        },
      };
      const corrected = dataOf<FuelEntry>(await as(arjun).put(station(third.id), pick).expect(200));
      expect(corrected.stationName).toBe("Shell Sohna Road");
      expect(corrected.stationId).not.toBe(named.stationId);
      const again = dataOf<FuelEntry>(await as(arjun).put(station(second.id), pick).expect(200));
      expect(again.stationId).toBe(corrected.stationId);
    } finally {
      vi.unstubAllGlobals();
    }

    // Typing another name in the fill-up unlinks it; removing a link keeps the fill-up.
    const renamed = dataOf<FuelEntry>(
      await as(arjun)
        .patch(`${entries(car.id)}/${second.id}`, { stationName: "Some other pump" })
        .expect(200),
    );
    expect(renamed).toMatchObject({ stationId: null, stationName: "Some other pump" });
    const removed = dataOf<FuelEntry>(await as(arjun).delete(station(first.id)).expect(200));
    expect(removed).toMatchObject({ stationId: null, stationName: null, latitude: 28.4225 });

    await as(arjun).put(station(first.id), {}).expect(400);
    await as(arjun).put(station(first.id), { name: "HP", stationId: named.stationId }).expect(400);
    // No position: nothing to search around or place a named station at.
    const unlocated = dataOf<FuelEntry>(
      await as(arjun)
        .post(entries(car.id), {
          ...fillUp,
          filledAt: "2026-11-20T08:00:00.000Z",
          odometerKm: "10,500",
        })
        .expect(201),
    );
    await as(arjun)
      .post(`${entries(car.id)}/${unlocated.id}/station-candidates`, {})
      .expect(409);
    await as(arjun).put(station(unlocated.id), { name: "HP Sohna Road" }).expect(409);

    // Another user can't search around Arjun's fill-ups, change their station or link his stations.
    await as(priya)
      .post(`${entries(car.id)}/${first.id}/station-candidates`, {})
      .expect(404);
    await as(priya).put(station(first.id), { name: "Mine" }).expect(404);
    await as(priya).delete(station(first.id)).expect(404);
    const hers = await vehicle(priya);
    const herFill = dataOf<FuelEntry>(
      await as(priya).post(entries(hers.id), placed(10, 28.4225)).expect(201),
    );
    await as(priya)
      .put(`${entries(hers.id)}/${herFill.id}/station`, { stationId: named.stationId })
      .expect(404);
  });

  it("shows a station's visits, spending and fill-ups, filtered; a rename reaches its fill-ups", async () => {
    const car = await vehicle(arjun);
    const bike = await vehicle(arjun);
    const STATIONS = "/api/v1/fuel-stations";
    const fill = async (vehicleId: string, day: number, values: object = {}) =>
      dataOf<FuelEntry>(
        await as(arjun)
          .post(entries(vehicleId), {
            ...fillUp,
            stationName: undefined,
            filledAt: `2026-11-${day}T08:30:00.000Z`,
            odometerKm: String(8000 + day * 100),
            latitude: 28.4225,
            longitude: 77.0726,
            ...values,
          })
          .expect(201),
      );
    const link = (vehicleId: string, id: string, body: object) =>
      as(arjun)
        .put(`${entries(vehicleId)}/${id}/station`, body)
        .expect(200);

    const first = await fill(car.id, 10, {
      quantity: "30",
      pricePerUnit: "100",
      totalAmount: "3000",
    });
    const pump = dataOf<FuelEntry>(
      await link(car.id, first.id, { name: "HP Sector 56" }),
    ).stationId!;
    const second = await fill(car.id, 12, {
      quantity: "20.5",
      pricePerUnit: "100",
      totalAmount: "2050",
    });
    await link(car.id, second.id, { stationId: pump });
    const third = await fill(bike.id, 14, {
      quantity: "5",
      pricePerUnit: "100.01",
      totalAmount: "500.05",
    });
    await link(bike.id, third.id, { stationId: pump });
    await fill(car.id, 16); // Not linked: never counted.

    const details = async (query = "") =>
      dataOf<FuelStationDetails>(await as(arjun).get(`${STATIONS}/${pump}${query}`).expect(200));
    expect(await details()).toEqual({
      id: pump,
      source: "USER",
      sourceId: null,
      name: "HP Sector 56",
      address: null,
      latitude: 28.4225,
      longitude: 77.0726,
      stats: {
        visits: 3,
        totalAmount: "5550.05",
        averageAmount: "1850.02",
        quantities: [{ unit: "L", visits: 3, total: "55.500", average: "18.500" }],
        firstVisit: "2026-11-10T08:30:00.000Z",
        lastVisit: "2026-11-14T08:30:00.000Z",
        vehicles: [
          {
            vehicleId: car.id,
            visits: 2,
            totalAmount: "5050.00",
            lastVisit: "2026-11-12T08:30:00.000Z",
          },
          {
            vehicleId: bike.id,
            visits: 1,
            totalAmount: "500.05",
            lastVisit: "2026-11-14T08:30:00.000Z",
          },
        ],
      },
      // Of every fill-up of the account's (earlier tests' too).
      share: expect.any(Number) as number,
      months: [{ month: "2026-11", visits: 3, totalAmount: "5550.05" }],
      // The car's two full tanks here each opened a sequence (9,000 → 9,200 → 9,600 km): too few
      // for a figure. The bike's has no full tank after it yet.
      mileage: [
        {
          vehicleId: car.id,
          fuelType: "PETROL",
          fullTanks: 2,
          observations: 2,
          mileage: null,
          overall: { mileage: "11.34", observations: 2 },
        },
        {
          vehicleId: bike.id,
          fuelType: "PETROL",
          fullTanks: 1,
          observations: 0,
          mileage: null,
          overall: null,
        },
      ],
    });
    // The map's filters: a vehicle, and days in the account's time zone.
    expect((await details(`?vehicleId=${bike.id}`)).stats).toMatchObject({
      visits: 1,
      totalAmount: "500.05",
    });
    expect((await details("?from=2026-11-11&to=2026-11-12")).stats.visits).toBe(1);
    expect((await details("?fuelType=DIESEL")).stats).toMatchObject({
      visits: 0,
      averageAmount: null,
    });
    await as(arjun).get(`${STATIONS}/${pump}?from=2026-11-12&to=2026-11-11`).expect(400);

    // Its fill-ups, newest first, a page at a time: whether located, never the coordinates.
    const page = await as(arjun).get(`${STATIONS}/${pump}/fill-ups?pageSize=2`).expect(200);
    const fills = dataOf<StationFillUp[]>(page);
    expect(fills.map((row) => row.id)).toEqual([third.id, second.id]);
    expect((page.body as ApiSuccessResponse<StationFillUp[]>).meta).toMatchObject({
      total: 3,
      totalPages: 2,
    });
    expect(fills[0]).toEqual({
      id: third.id,
      vehicleId: bike.id,
      filledAt: "2026-11-14T08:30:00.000Z",
      fuelType: "PETROL",
      quantity: "5.000",
      pricePerUnit: "100.010",
      totalAmount: "500.05",
      odometerKm: 9400,
      located: true,
      locationCapturedAt: null,
      stationId: pump,
      observation: null,
    });
    // Each with the mileage observed after it: 400 km on the day-16 fill's 32.4 L, 200 km on 20.5 L.
    expect(
      dataOf<StationFillUp[]>(
        await as(arjun).get(`${STATIONS}/${pump}/fill-ups?vehicleId=${car.id}`).expect(200),
      ).map((row) => [row.id, row.observation]),
    ).toEqual([
      [second.id, { mileage: "12.35", distanceKm: 400 }],
      [first.id, { mileage: "9.76", distanceKm: 200 }],
    ]);

    // Rankings and the summary, by the car: 5,050 of its 8,430 at this station.
    expect((await details(`?vehicleId=${car.id}`)).share).toBe(59.9);
    const ranked = dataOf<StationRanking[]>(
      await as(arjun).get(`${STATIONS}?vehicleId=${car.id}&sort=spend`).expect(200),
    );
    expect(ranked).toEqual([
      expect.objectContaining({
        id: pump,
        name: "HP Sector 56",
        share: 59.9,
        stats: expect.objectContaining({ visits: 2, totalAmount: "5050.00" }) as object,
      }),
    ]);
    expect(
      dataOf<StationsSummary>(
        await as(arjun).get(`${STATIONS}/summary?vehicleId=${car.id}`).expect(200),
      ),
    ).toEqual({
      stations: 1,
      visits: 2,
      totalAmount: "5050.00",
      share: 59.9,
      quantities: [{ unit: "L", visits: 2, total: "50.500", average: "25.250" }],
      fillUps: { total: 3, totalAmount: "8430.00", locatedUnlinked: 1, unlocated: 0 },
    });
    await as(arjun).get(`${STATIONS}?sort=cheapest`).expect(400);

    // A rename reaches every linked fill-up and its expense.
    const renamed = dataOf<FuelStationDetails>(
      await as(arjun).patch(`${STATIONS}/${pump}`, { name: "HP COCO Sector 56" }).expect(200),
    );
    expect(renamed).toMatchObject({ name: "HP COCO Sector 56", stats: { visits: 3 } });
    expect(
      dataOf<FuelEntry>(await as(arjun).get(`${entries(bike.id)}/${third.id}`)).stationName,
    ).toBe("HP COCO Sector 56");
    const expenses = dataOf<Expense[]>(
      await as(arjun).get(`/api/v1/expenses?vehicleId=${car.id}&source=FUEL`).expect(200),
    );
    expect(
      expenses.filter((expense) => expense.vendor === "HP COCO Sector 56").map((e) => e.title),
    ).toEqual(["HP COCO Sector 56", "HP COCO Sector 56"]);
    await as(arjun).patch(`${STATIONS}/${pump}`, { name: " " }).expect(400);

    // A station every fill-up was corrected away from is no longer suggested.
    const stray = dataOf<FuelEntry>(await link(car.id, second.id, { name: "Wrong pump" }));
    await as(arjun)
      .delete(`${entries(car.id)}/${second.id}/station`)
      .expect(200);
    const offered = dataOf<StationCandidates>(
      await as(arjun)
        .post(`${entries(car.id)}/${second.id}/station-candidates`, {})
        .expect(200),
    );
    // (Earlier tests' stations nearby are offered too.)
    const offeredIds = offered.candidates.map((candidate) => candidate.stationId);
    expect(offeredIds).toContain(pump);
    expect(stray.stationId).not.toBe(pump);
    expect(offeredIds).not.toContain(stray.stationId);
    // It is gone, not just hidden: a place the user no longer has a fill-up for.
    await as(arjun).get(`${STATIONS}/${stray.stationId}`).expect(404);

    // Nobody else's: not the station, its fill-ups, a rename, or a filter by another's vehicle.
    const theirs = dataOf<StationRanking[]>(await as(priya).get(STATIONS).expect(200));
    expect(theirs.map((station) => station.id)).not.toContain(pump);
    await as(priya).get(`${STATIONS}/summary?vehicleId=${car.id}`).expect(404);
    await as(priya).get(`${STATIONS}/${pump}`).expect(404);
    await as(priya).get(`${STATIONS}/${pump}/fill-ups`).expect(404);
    await as(priya).patch(`${STATIONS}/${pump}`, { name: "Mine" }).expect(404);
    const hers = await vehicle(priya);
    await as(arjun).get(`${STATIONS}/${pump}?vehicleId=${hers.id}`).expect(404);
    await as(arjun).get(`${STATIONS}/${randomUUID()}`).expect(404);
  });

  it("maps located fill-ups across vehicles, filtered by the account's days, never another user's", async () => {
    const car = await vehicle(arjun);
    const bike = await vehicle(arjun);
    const at = (latitude: number) => ({
      latitude,
      longitude: 77.0726,
      location: "Sector 29, Gurugram, Haryana",
    });
    const located = dataOf<FuelEntry>(
      await as(arjun)
        .post(entries(car.id), { ...fillUp, ...at(28.4595) })
        .expect(201),
    );
    // No location: stays in the history, never on the map.
    const unlocated = dataOf<FuelEntry>(
      await as(arjun)
        .post(entries(car.id), {
          ...fillUp,
          filledAt: "2026-11-25T08:00:00.000Z",
          odometerKm: "8,600",
        })
        .expect(201),
    );
    // 20:00 UTC on 26/11 is 01:30 on 27/11 in India, the account's zone.
    const late = dataOf<FuelEntry>(
      await as(arjun)
        .post(entries(bike.id), {
          ...fillUp,
          filledAt: "2026-11-26T20:00:00.000Z",
          odometerKm: "7,100",
          ...at(28.4601),
        })
        .expect(201),
    );
    const map = async (token: string, query: string) =>
      dataOf<FuelLocation[]>(await as(token).get(`/api/v1/fuel-locations?${query}`).expect(200));
    const ids = (points: FuelLocation[]) => points.map((point) => point.id);

    const carPoints = await map(arjun, `vehicleId=${car.id}`);
    expect(ids(carPoints)).toEqual([located.id]);
    // Only what the map shows: no payment method, notes or mileage.
    expect(carPoints[0]).toEqual({
      id: located.id,
      vehicleId: car.id,
      filledAt: "2026-11-24T08:30:00.000Z",
      latitude: 28.4595,
      longitude: 77.0726,
      location: "Sector 29, Gurugram, Haryana",
      locationCapturedAt: null,
      stationId: null,
      stationName: "IndianOil XP95",
      fuelType: "PETROL",
      quantity: "32.400",
      totalAmount: "3380.00",
      odometerKm: 8412,
    });
    const every = ids(await map(arjun, "pageSize=100"));
    expect(every).toEqual(expect.arrayContaining([located.id, late.id]));
    expect(every).not.toContain(unlocated.id);

    expect(ids(await map(arjun, `vehicleId=${bike.id}&to=2026-11-26`))).toEqual([]);
    expect(ids(await map(arjun, `vehicleId=${bike.id}&from=2026-11-27&to=2026-11-27`))).toEqual([
      late.id,
    ]);
    expect(ids(await map(arjun, `vehicleId=${car.id}&fuelType=DIESEL`))).toEqual([]);
    await as(arjun).get(`/api/v1/fuel-locations?from=2026-11-27&to=2026-11-26`).expect(400);

    // Another user: 404 for the vehicle, and none of these points in her own map.
    await as(priya).get(`/api/v1/fuel-locations?vehicleId=${car.id}`).expect(404);
    expect(ids(await map(priya, "pageSize=100"))).not.toContain(located.id);
    await request(app.getHttpServer()).get("/api/v1/fuel-locations").expect(401);
  });

  it("looks up the address of a point for signed-in users only", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            address: { suburb: "Sector 29", city: "Gurugram", state: "Haryana" },
          }),
        ),
      ),
    );
    try {
      const res = await as(arjun)
        .post("/api/v1/geocode/reverse", { latitude: 28.4595, longitude: 77.0726 })
        .expect(200);
      expect(dataOf<{ address: string | null }>(res)).toEqual({
        address: "Sector 29, Gurugram, Haryana",
      });
      await as(arjun).post("/api/v1/geocode/reverse", { latitude: 95, longitude: 77 }).expect(400);
      await request(app.getHttpServer())
        .post("/api/v1/geocode/reverse")
        .send({ latitude: 28, longitude: 77 })
        .expect(401);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("pages, filters and searches the history after computing mileage on all of it", async () => {
    const car = await vehicle(arjun);
    const days = ["2026-11-01", "2026-11-05", "2026-11-10", "2026-11-15", "2026-11-20"];
    for (const [index, day] of days.entries()) {
      await as(arjun)
        .post(entries(car.id), {
          ...fillUp,
          filledAt: `${day}T08:00:00.000Z`,
          odometerKm: 8000 + index * 300,
          isFullTank: index !== 2,
          stationName: index === 3 ? "Shell V-Power" : "IndianOil XP95",
        })
        .expect(201);
    }

    const first = await as(arjun)
      .get(`${entries(car.id)}?pageSize=2`)
      .expect(200);
    expect(dataOf<FuelEntry[]>(first).map((e) => e.odometerKm)).toEqual([9200, 8900]);
    expect((first.body as ApiSuccessResponse<FuelEntry[]>).meta).toEqual({
      page: 1,
      pageSize: 2,
      total: 5,
      totalPages: 3,
    });

    // The partial is still "rolled in": statuses come from the whole history, not the page.
    const partial = dataOf<FuelEntry[]>(
      await as(arjun)
        .get(`${entries(car.id)}?tank=partial`)
        .expect(200),
    );
    expect(partial.map((e) => [e.odometerKm, e.mileageStatus])).toEqual([[8600, "ROLLED_IN"]]);

    const shell = await as(arjun)
      .get(`${entries(car.id)}?search=shell`)
      .expect(200);
    expect(dataOf<FuelEntry[]>(shell).map((e) => e.stationName)).toEqual(["Shell V-Power"]);
    expect((shell.body as ApiSuccessResponse<FuelEntry[]>).meta).toMatchObject({ total: 1 });

    await as(arjun)
      .get(`${entries(car.id)}?tank=half`)
      .expect(400);
  });

  it("follows a corrected odometer typo down, and keeps old fills editable after a fuel change", async () => {
    const car = await vehicle(arjun);
    await as(arjun)
      .post(entries(car.id), { ...fillUp, filledAt: "2026-11-01T08:00:00.000Z", odometerKm: 7900 })
      .expect(201);
    const typo = dataOf<FuelEntry>(
      await as(arjun)
        .post(entries(car.id), { ...fillUp, odometerKm: 84120 })
        .expect(201),
    );
    const odometer = async () =>
      dataOf<Vehicle>(await as(arjun).get(`${VEHICLES}/${car.id}`).expect(200)).odometerKm;
    expect(await odometer()).toBe(84120);

    await as(arjun)
      .patch(`${entries(car.id)}/${typo.id}`, { odometerKm: 8412 })
      .expect(200);
    expect(await odometer()).toBe(8412);

    // The vehicle becomes diesel; its old petrol fill-ups can still be edited (fuel unchanged)…
    await as(arjun).patch(`${VEHICLES}/${car.id}`, { fuelType: "DIESEL" }).expect(200);
    await as(arjun)
      .patch(`${entries(car.id)}/${typo.id}`, { fuelType: "PETROL", notes: "Old car fuel" })
      .expect(200);
    // …but a fill-up can't be switched to a fuel the vehicle doesn't take.
    const other = dataOf<FuelEntry[]>(await as(arjun).get(entries(car.id)).expect(200))[1]!;
    await as(arjun)
      .patch(`${entries(car.id)}/${other.id}`, { fuelType: "CNG" })
      .expect(400);
  });

  it("keeps every fill-up's expense in step: one per fill-up, read-only in Expenses", async () => {
    const car = await vehicle(arjun);
    const linked = async () => {
      const res = await as(arjun)
        .get(`/api/v1/expenses?vehicleId=${car.id}&source=FUEL`)
        .expect(200);
      return (res.body as ApiSuccessResponse<Expense[]>).data;
    };
    // 00:30 IST on 1 Nov is still 31 Oct in UTC: the expense is dated by the day in India.
    const entry = dataOf<FuelEntry>(
      await as(arjun)
        .post(entries(car.id), {
          ...fillUp,
          filledAt: "2026-10-31T19:00:00.000Z",
          odometerKm: 8000,
        })
        .expect(201),
    );
    expect(await linked()).toEqual([
      expect.objectContaining({
        sourceId: entry.id,
        title: "IndianOil XP95",
        amount: "3380.00",
        date: "2026-11-01",
        category: expect.objectContaining({ key: "FUEL" }) as object,
        subcategory: expect.objectContaining({ key: "FUEL.PETROL" }) as object,
        description: "32.4 L at ₹104.32/L",
        odometerKm: 8000,
        paymentMethod: "UPI",
        editable: false,
      }),
    ]);

    await as(arjun)
      .patch(`${entries(car.id)}/${entry.id}`, {
        quantity: "30",
        totalAmount: "3129.60",
        stationName: "HP Power95",
      })
      .expect(200);
    expect(await linked()).toEqual([
      expect.objectContaining({
        title: "HP Power95",
        amount: "3129.60",
        description: "30 L at ₹104.32/L",
      }),
    ]);

    // The expense can't be changed from Expenses…
    const expenseId = (await linked())[0]!.id;
    await as(arjun).patch(`/api/v1/expenses/${expenseId}`, { title: "x" }).expect(409);
    await as(arjun).delete(`/api/v1/expenses/${expenseId}`).expect(409);
    // …and goes with its fill-up.
    await as(arjun)
      .delete(`${entries(car.id)}/${entry.id}`)
      .expect(204);
    expect(await linked()).toEqual([]);
  });

  it("keeps an archived vehicle's fill-ups read-only", async () => {
    const car = await vehicle(arjun);
    const entry = dataOf<FuelEntry>(await as(arjun).post(entries(car.id), fillUp).expect(201));
    await as(arjun).post(`${VEHICLES}/${car.id}/archive`).expect(200);

    const res = await as(arjun).post(entries(car.id), fillUp).expect(409);
    expect(errorOf(res).code).toBe("CONFLICT");
    await as(arjun)
      .patch(`${entries(car.id)}/${entry.id}`, { notes: "x" })
      .expect(409);
    await as(arjun)
      .delete(`${entries(car.id)}/${entry.id}`)
      .expect(409);
    // Still readable.
    await as(arjun)
      .get(`${entries(car.id)}/${entry.id}`)
      .expect(200);
  });

  it("drops a station with its last fill-up, and maps the fill-ups still to identify", async () => {
    const STATIONS = "/api/v1/fuel-stations";
    const located = (vehicleId: string, day: number) =>
      as(arjun)
        .post(entries(vehicleId), {
          ...fillUp,
          stationName: undefined,
          filledAt: `2026-10-${day}T08:30:00.000Z`,
          odometerKm: String(5000 + day * 100),
          latitude: 12.9716,
          longitude: 77.5946,
        })
        .expect(201)
        .then((res) => dataOf<FuelEntry>(res));
    const name = async (vehicleId: string, id: string, station: string) =>
      dataOf<FuelEntry>(
        await as(arjun)
          .put(`${entries(vehicleId)}/${id}/station`, { name: station })
          .expect(200),
      ).stationId!;
    const exists = (id: string, status: 200 | 404) =>
      as(arjun).get(`${STATIONS}/${id}`).expect(status);

    const car = await vehicle(arjun);
    const [a, b, c] = [
      await located(car.id, 10),
      await located(car.id, 12),
      await located(car.id, 14),
    ];
    const shell = await name(car.id, a.id, "Shell MG Road");
    expect(await name(car.id, b.id, "Shell MG Road")).toBe(shell);

    // Only fill-ups without a station, for identifying past ones.
    const toIdentify = dataOf<FuelLocation[]>(
      await as(arjun)
        .get(`/api/v1/fuel-locations?vehicleId=${car.id}&unidentified=true`)
        .expect(200),
    );
    expect(toIdentify.map((point) => point.id)).toEqual([c.id]);

    // Still linked to one fill-up: kept. Deleting the last one drops it.
    await as(arjun)
      .delete(`${entries(car.id)}/${a.id}`)
      .expect(204);
    await exists(shell, 200);
    await as(arjun)
      .delete(`${entries(car.id)}/${b.id}`)
      .expect(204);
    await exists(shell, 404);

    // A correction to another station drops the one left behind; so does deleting the vehicle.
    const bp = await name(car.id, c.id, "BP Indiranagar");
    const hp = await name(car.id, c.id, "HP Indiranagar");
    await exists(bp, 404);
    await as(arjun).delete(`/api/v1/vehicles/${car.id}`).expect(204);
    await exists(hp, 404);

    // Suggesting your own stations calls no provider, so it isn't held to the search limit.
    const bike = await vehicle(arjun);
    const fill = await located(bike.id, 20);
    for (let i = 0; i < 12; i++) {
      await as(arjun)
        .post(`${entries(bike.id)}/${fill.id}/station-candidates`, { openStreetMap: false })
        .expect(200);
    }
  });

  it("deletes a fill-up", async () => {
    const car = await vehicle(arjun);
    const entry = dataOf<FuelEntry>(await as(arjun).post(entries(car.id), fillUp).expect(201));
    await as(arjun)
      .delete(`${entries(car.id)}/${entry.id}`)
      .expect(204);
    await as(arjun)
      .get(`${entries(car.id)}/${entry.id}`)
      .expect(404);
    await as(arjun)
      .delete(`${entries(car.id)}/${entry.id}`)
      .expect(404);
  });

  it("hides one user's fuel records from another (404, never 403)", async () => {
    const car = await vehicle(arjun);
    const entry = dataOf<FuelEntry>(await as(arjun).post(entries(car.id), fillUp).expect(201));

    await as(priya).get(entries(car.id)).expect(404);
    await as(priya).get(`${VEHICLES}/${car.id}/fuel-summary`).expect(404);
    await as(priya)
      .get(`${entries(car.id)}/${entry.id}`)
      .expect(404);
    await as(priya).post(entries(car.id), fillUp).expect(404);
    await as(priya)
      .patch(`${entries(car.id)}/${entry.id}`, { notes: "x" })
      .expect(404);
    await as(priya)
      .delete(`${entries(car.id)}/${entry.id}`)
      .expect(404);

    // Nor through her own vehicle's URL.
    const hers = await vehicle(priya);
    await as(priya)
      .get(`${entries(hers.id)}/${entry.id}`)
      .expect(404);
  });
});
