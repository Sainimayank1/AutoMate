/**
 * Saved fault code scans (Diagnostics phase 4) through the real HTTP pipeline and database:
 * saving, ownership, the comparison with the previous scan and the code history. Users are
 * created under a throwaway domain and deleted afterwards (everything cascades).
 */
import { randomUUID } from "node:crypto";

import {
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type CreateDiagnosticScanInput,
  type DashboardOverview,
  type DiagnosticCodeHistory,
  type DiagnosticScan,
  type DiagnosticScanDetail,
  type PageMeta,
  type ServiceRecord,
  todayIn,
  type Vehicle,
} from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";

import { signUp as registerAndVerify } from "./support/accounts";

const DOMAIN = "diagnostics.e2e.automate.test";

describe("Diagnostic scans (e2e)", () => {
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
    const signUp = async (name: string) =>
      (
        await registerAndVerify(
          app,
          {
            name,
            email: `diagnostics-${randomUUID()}@${DOMAIN}`,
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
    delete: (url: string) =>
      request(app.getHttpServer()).delete(url).auth(token, { type: "bearer" }),
  });
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;
  const metaOf = (res: request.Response) =>
    (res.body as ApiSuccessResponse<unknown, PageMeta>).meta;
  const errorOf = (res: request.Response) => (res.body as ApiErrorResponse).error;

  async function vehicle(token: string) {
    const plate = `KA${Math.floor(10 + Math.random() * 89)}DG${Math.floor(1000 + Math.random() * 9000)}`;
    const res = await as(token)
      .post("/api/v1/vehicles", {
        make: "Maruti Suzuki",
        model: "Victoris",
        manufacturingYear: 2025,
        category: "SUV",
        registrationNumber: plate,
        fuelType: "PETROL",
        transmission: "MANUAL",
        ownershipType: "OWNED",
        odometerKm: 8000,
      })
      .expect(201);
    return dataOf<Vehicle>(res);
  }

  const scans = (vehicleId: string) => `/api/v1/vehicles/${vehicleId}/diagnostic-scans`;
  const done = { state: "done" } as const;
  /** A scan read over Bluetooth, the given codes stored on the engine ECU, `hoursAgo` back. */
  const scan = (
    codes: string[],
    hoursAgo: number,
    overrides: Partial<CreateDiagnosticScanInput> = {},
  ): CreateDiagnosticScanInput => ({
    scannedAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
    transport: "BLE",
    adapterName: "OBDLink CX",
    adapterVersion: "ELM327 v1.5",
    protocol: "6",
    ecus: ["7E8", "7E9"],
    supportedPids: [0x01, 0x0c, 0x0d, 0x21],
    steps: {
      STATUS: done,
      STORED: done,
      PENDING: done,
      PERMANENT: { state: "unsupported" },
      FREEZE_FRAME: done,
      COUNTERS: done,
    },
    statuses: [
      {
        ecu: "7E8",
        milOn: codes.length > 0,
        confirmedCount: codes.length,
        ignition: "SPARK",
        monitors: [
          { name: "Misfire", state: "COMPLETE" },
          { name: "Catalyst", state: "INCOMPLETE" },
        ],
      },
      { ecu: "7E9", milOn: false, confirmedCount: 0, ignition: "SPARK", monitors: [] },
    ],
    codes: codes.map((code) => ({ code, kind: "STORED", ecu: "7E8" })),
    freezeFrame: null,
    counters: [{ pid: 0x21, value: 42 }],
    ...overrides,
  });

  it("saves a scan, keeps it as read and returns it again for a retried save", async () => {
    const car = await vehicle(arjun);
    const id = randomUUID();
    const body = scan(["P0301", "P0420"], 2, {
      id,
      freezeFrame: { code: "P0301", ecu: "7E8", values: [{ pid: 0x0c, value: 812 }] },
      notes: "Rough idle at the signal",
    });
    const saved = dataOf<DiagnosticScanDetail>(
      await as(arjun).post(scans(car.id), body).expect(201),
    );
    expect(saved).toMatchObject({
      id,
      vehicleId: car.id,
      transport: "BLE",
      protocol: "6",
      status: "COMPLETE",
      // Any ECU's light; the counts added up.
      milOn: true,
      confirmedCount: 2,
      codes: [
        { code: "P0301", kind: "STORED", ecu: "7E8" },
        { code: "P0420", kind: "STORED", ecu: "7E8" },
      ],
      freezeFrame: { code: "P0301", ecu: "7E8", values: [{ pid: 0x0c, value: 812 }] },
      counters: [{ pid: 0x21, value: 42 }],
      notes: "Rough idle at the signal",
      changes: null,
      comparison: { previous: null, complete: true },
    });
    expect(saved.comparison.codes.map(({ change }) => change)).toEqual(["NEW", "NEW"]);

    // The same id again (a retried save) gives back the saved scan, not a second one.
    await as(arjun).post(scans(car.id), body).expect(201);
    expect(await prisma.diagnosticScan.count({ where: { vehicleId: car.id } })).toBe(1);
  });

  it("refuses the simulator, impossible readings, unknown codes and future scans", async () => {
    const car = await vehicle(arjun);
    const refused = async (body: object, field: string) => {
      const res = await as(arjun).post(scans(car.id), body).expect(400);
      expect(errorOf(res).details).toContainEqual(expect.objectContaining({ field }));
    };
    await refused({ ...scan([], 1), transport: "SIMULATED" }, "transport");
    await refused(
      scan([], 1, {
        freezeFrame: { code: "P0301", ecu: "7E8", values: [{ pid: 0x05, value: 215 }] },
      }),
      "freezeFrame.values.0",
    );
    await refused(scan(["X0301"], 1), "codes.0.code");
    await refused(scan([], -48), "scannedAt");
    const twice = scan([], 1);
    twice.codes = [
      { code: "P0301", kind: "STORED", ecu: "7E8" },
      { code: "P0301", kind: "STORED", ecu: "7E8" },
    ];
    await refused(twice, "codes");
    expect(await prisma.diagnosticScan.count({ where: { vehicleId: car.id } })).toBe(0);
  });

  it("compares each scan with the one before and never calls a missing code repaired", async () => {
    const car = await vehicle(arjun);
    const first = dataOf<DiagnosticScanDetail>(
      await as(arjun)
        .post(scans(car.id), scan(["P0301", "P0420"], 30))
        .expect(201),
    );
    // A scan whose stored-codes step failed: what it didn't read isn't "no longer reported".
    const partial = dataOf<DiagnosticScanDetail>(
      await as(arjun)
        .post(
          scans(car.id),
          scan([], 20, {
            steps: { ...scan([], 0).steps, STORED: { state: "failed", problem: "NO_ANSWER" } },
          }),
        )
        .expect(201),
    );
    expect(partial).toMatchObject({
      status: "PARTIAL",
      changes: null,
      comparison: { previous: { id: first.id }, complete: false, codes: [] },
    });
    const latest = dataOf<DiagnosticScanDetail>(
      await as(arjun)
        .post(scans(car.id), scan(["P0301", "P0171"], 10))
        .expect(201),
    );
    expect(latest.comparison.previous?.id).toBe(first.id);
    expect(
      latest.comparison.codes.map(({ code, change, streak }) => [code, change, streak]),
    ).toEqual([
      ["P0171", "NEW", 1],
      ["P0301", "STILL_REPORTED", 2],
      ["P0420", "NO_LONGER_REPORTED", 0],
    ]);

    const list = await as(arjun)
      .get(`${scans(car.id)}?pageSize=2`)
      .expect(200);
    expect(metaOf(list)).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(dataOf<DiagnosticScan[]>(list).map(({ id, changes }) => [id, changes])).toEqual([
      [latest.id, { new: 1, noLongerReported: 1 }],
      [partial.id, null],
    ]);
    const withCode = dataOf<DiagnosticScan[]>(
      await as(arjun)
        .get(`${scans(car.id)}?code=P0420`)
        .expect(200),
    );
    expect(withCode.map(({ id }) => id)).toEqual([first.id]);
    await as(arjun)
      .get(`${scans(car.id)}?code=oil`)
      .expect(400);

    const history = dataOf<DiagnosticCodeHistory[]>(
      await as(arjun).get(`/api/v1/vehicles/${car.id}/diagnostic-codes`).expect(200),
    );
    expect(
      history.map(({ code, inLatestScan, timesSeen }) => [code, inLatestScan, timesSeen]),
    ).toEqual([
      ["P0171", true, 1],
      ["P0301", true, 2],
      ["P0420", false, 1],
    ]);
  });

  it("changes only the notes, deletes, and keeps archived vehicles read-only", async () => {
    const car = await vehicle(arjun);
    const saved = dataOf<DiagnosticScanDetail>(
      await as(arjun)
        .post(scans(car.id), scan(["P0301"], 1))
        .expect(201),
    );
    const edited = dataOf<DiagnosticScanDetail>(
      await as(arjun)
        .patch(`${scans(car.id)}/${saved.id}`, { notes: "Plugs replaced", codes: [] })
        .expect(200),
    );
    expect(edited).toMatchObject({ notes: "Plugs replaced", codes: [{ code: "P0301" }] });

    await as(arjun).post(`/api/v1/vehicles/${car.id}/archive`).expect(200);
    await as(arjun).post(scans(car.id), scan([], 0)).expect(409);
    await as(arjun)
      .delete(`${scans(car.id)}/${saved.id}`)
      .expect(409);
    await as(arjun)
      .get(`${scans(car.id)}/${saved.id}`)
      .expect(200);
    await as(arjun).post(`/api/v1/vehicles/${car.id}/restore`).expect(200);

    await as(arjun)
      .delete(`${scans(car.id)}/${saved.id}`)
      .expect(204);
    await as(arjun)
      .get(`${scans(car.id)}/${saved.id}`)
      .expect(404);
    await as(arjun)
      .delete(`${scans(car.id)}/${saved.id}`)
      .expect(404);
    expect(await prisma.diagnosticScanCode.count({ where: { scanId: saved.id } })).toBe(0);
  });

  it("links a repair to a code and reports what the scans after it said, never a fix", async () => {
    const car = await vehicle(arjun);
    const records = `/api/v1/vehicles/${car.id}/service-records`;
    const status = async () =>
      dataOf<DashboardOverview>(
        await as(arjun).get(`/api/v1/dashboard/overview?vehicleId=${car.id}`).expect(200),
      ).status;
    const first = dataOf<DiagnosticScanDetail>(
      await as(arjun)
        .post(scans(car.id), scan(["P0301"], 48))
        .expect(201),
    );

    // Before any repair: the misfire is the dashboard's most urgent item.
    expect(await status()).toMatchObject({
      data: {
        items: [
          {
            id: `diagnostics:${first.id}`,
            severity: "critical",
            title: "Check-engine light on: P0301",
            source: "diagnostics",
            state: "reported",
            action: { label: "Log repair", href: "/maintenance/records/new?faultCode=P0301" },
          },
        ],
      },
    });

    const repair = {
      type: "REPAIR",
      title: "Ignition coil replaced",
      categoryKey: "ENGINE.DIAGNOSTICS",
      serviceDate: todayIn("Asia/Kolkata", new Date(Date.now() - 30 * 3_600_000)),
      faultCodes: ["P0301"],
    };
    await as(arjun)
      .post(records, { ...repair, faultCodes: ["X0301"] })
      .expect(400);
    await as(arjun)
      .post(records, { ...repair, faultCodes: ["P0301", "P0301"] })
      .expect(400);
    const record = dataOf<ServiceRecord>(await as(arjun).post(records, repair).expect(201));
    expect(record.faultCodes).toEqual(["P0301"]);

    // Logged after the latest scan: information, scan again to check.
    expect(await status()).toMatchObject({
      data: {
        items: [
          {
            id: `diagnostics:${first.id}:repaired`,
            severity: "info",
            title: "Repair logged for P0301: scan again to check",
          },
        ],
      },
    });
    const codes = `/api/v1/vehicles/${car.id}/diagnostic-codes`;
    expect(
      dataOf<DiagnosticCodeHistory[]>(await as(arjun).get(codes).expect(200))[0],
    ).toMatchObject({
      code: "P0301",
      repair: { recordId: record.id, scansSince: 0, reportedSince: false },
    });

    const second = dataOf<DiagnosticScanDetail>(
      await as(arjun).post(scans(car.id), scan([], 1)).expect(201),
    );
    const detail = dataOf<DiagnosticScanDetail>(
      await as(arjun)
        .get(`${scans(car.id)}/${second.id}`)
        .expect(200),
    );
    expect(detail.comparison.codes).toEqual([
      expect.objectContaining({
        code: "P0301",
        change: "NO_LONGER_REPORTED",
        repair: {
          recordId: record.id,
          title: "Ignition coil replaced",
          serviceDate: repair.serviceDate,
        },
      }),
    ]);
    expect(
      dataOf<DiagnosticCodeHistory[]>(await as(arjun).get(codes).expect(200))[0],
    ).toMatchObject({
      code: "P0301",
      inLatestScan: false,
      repair: { scansSince: 1, reportedSince: false },
    });
    // The latest scan reports nothing: no item.
    const after = await status();
    expect(after.state === "ok" && after.data.items.map(({ source }) => source)).not.toContain(
      "diagnostics",
    );

    // Unlinking the code takes the repair off the history.
    await as(arjun).patch(`${records}/${record.id}`, { faultCodes: [] }).expect(200);
    expect(
      dataOf<DiagnosticCodeHistory[]>(await as(arjun).get(codes).expect(200))[0]?.repair,
    ).toBeNull();
  });

  it("never shows or changes another user's scans, and goes with a deleted vehicle", async () => {
    const car = await vehicle(arjun);
    const saved = dataOf<DiagnosticScanDetail>(
      await as(arjun)
        .post(scans(car.id), scan(["P0301"], 1))
        .expect(201),
    );
    const other = await vehicle(priya);

    await as(priya).get(scans(car.id)).expect(404);
    await as(priya).get(`/api/v1/vehicles/${car.id}/diagnostic-codes`).expect(404);
    await as(priya)
      .get(`${scans(car.id)}/${saved.id}`)
      .expect(404);
    await as(priya).post(scans(car.id), scan([], 0)).expect(404);
    await as(priya)
      .patch(`${scans(car.id)}/${saved.id}`, { notes: "x" })
      .expect(404);
    await as(priya)
      .delete(`${scans(car.id)}/${saved.id}`)
      .expect(404);
    // Through her own vehicle's path: still not hers.
    await as(priya)
      .get(`${scans(other.id)}/${saved.id}`)
      .expect(404);
    await as(priya)
      .patch(`${scans(other.id)}/${saved.id}`, { notes: "x" })
      .expect(404);
    await as(priya)
      .delete(`${scans(other.id)}/${saved.id}`)
      .expect(404);
    // Reusing the id of someone else's scan is a conflict, never a way in.
    await as(priya)
      .post(scans(other.id), scan([], 0, { id: saved.id }))
      .expect(409);
    expect(dataOf<DiagnosticScan[]>(await as(priya).get(scans(other.id)).expect(200))).toEqual([]);

    await as(arjun).delete(`/api/v1/vehicles/${car.id}`).expect(204);
    expect(await prisma.diagnosticScan.count({ where: { id: saved.id } })).toBe(0);
  });
});
