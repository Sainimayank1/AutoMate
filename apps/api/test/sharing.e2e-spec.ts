/**
 * Vehicle sharing and ownership (docs/architecture/vehicle-sharing.md) through the real pipeline
 * and database: roles, isolation between vehicles and accounts, authorship, invitations, losing
 * access, and a transfer that keeps the vehicle and its history as they were.
 */
import { randomUUID } from "node:crypto";

import {
  addDays,
  type ApiSuccessResponse,
  type FuelEntry,
  type MemberRole,
  type NotificationItem,
  type SearchResult,
  todayIn,
  type Vehicle,
  type VehicleActivity,
  type VehicleInvitation,
  type VehicleMember,
  type VehicleTransfer,
} from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { seedSystemExpenseCategories } from "@/modules/expenses/expense-categories.seed";
import { VEHICLE_RECORD_TABLES } from "@/modules/transfers/hand-over";

import { lastEmail, signUp as registerAndVerify } from "./support/accounts";

const DOMAIN = "sharing.e2e.automate.test";
const V1 = "/api/v1";

interface Person {
  id: string;
  token: string;
  email: string;
  name: string;
}

describe("Vehicle sharing (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let wash: string;
  const today = todayIn("Asia/Kolkata", new Date());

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
    wash = (await prisma.expenseCategory.findUniqueOrThrow({ where: { key: "DAILY_USAGE" } })).id;
  }, 30_000);

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  const person = async (name: string): Promise<Person> => {
    const email = `share-${randomUUID()}@${DOMAIN}`;
    const { session } = await registerAndVerify(app, {
      name,
      email,
      password: "Drive2026safe",
      acceptedTerms: true,
    });
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { id, token: session.accessToken, email, name };
  };
  const as = ({ token }: Person) => {
    const call =
      (method: "get" | "post" | "patch" | "put" | "delete") => (url: string, body?: object) => {
        const sent = request(app.getHttpServer())
          [method](`${V1}${url}`)
          .auth(token, { type: "bearer" });
        return body ? sent.send(body) : sent;
      };
    return {
      get: call("get"),
      post: call("post"),
      patch: call("patch"),
      put: call("put"),
      delete: call("delete"),
    };
  };
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;

  const addVehicle = async (owner: Person, model = "Victoris") =>
    dataOf<Vehicle>(
      await as(owner)
        .post("/vehicles", {
          make: "Maruti Suzuki",
          model,
          manufacturingYear: 2025,
          category: "SUV",
          registrationNumber: `HR26${randomUUID()
            .slice(0, 2)
            .replace(/[^a-z]/g, "a")
            .toUpperCase()}${Math.floor(1000 + Math.random() * 9000)}`,
          fuelType: "PETROL",
          transmission: "MANUAL",
          ownershipType: "OWNED",
          odometerKm: 8000,
          vin: "MA3EYD81S00123456",
          purchasePrice: "1250000",
        })
        .expect(201),
    );
  /** Straight into the table: the invitation flow has its own test (and its rate limit). */
  const join = (vehicleId: string, member: Person, role: MemberRole) =>
    prisma.vehicleMember.create({ data: { vehicleId, userId: member.id, role } });
  const fill = (odometerKm = 8200, more: object = {}) => ({
    filledAt: `${addDays(today, -3)}T09:00:00.000+05:30`,
    odometerKm,
    fuelType: "PETROL",
    quantity: "30",
    pricePerUnit: "100",
    totalAmount: "3000",
    isFullTank: true,
    ...more,
  });
  const cost = (vehicleId: string, more: object = {}) => ({
    allocation: { mode: "single", vehicleId },
    categoryId: wash,
    title: "Foam wash",
    amount: "450",
    date: addDays(today, -2),
    ...more,
  });
  const service = {
    type: "ROUTINE_SERVICE",
    title: "Oil change",
    categoryKey: "ENGINE.ENGINE_OIL",
    serviceDate: addDays(today, -2),
    totalAmount: "2500",
  };
  const paper = (vehicleId: string | null, name = "Insurance") => ({
    vehicleId,
    type: vehicleId ? "INSURANCE" : "DRIVING_LICENCE",
    name,
    expiryDate: addDays(today, 10),
  });

  it("lets each role do what the permission table says, and nothing else", async () => {
    const owner = await person("Arjun Mehta");
    const car = await addVehicle(owner);
    const mine = dataOf<FuelEntry>(
      await as(owner).post(`/vehicles/${car.id}/fuel-entries`, fill()).expect(201),
    );
    const doc = dataOf<{ id: string }>(
      await as(owner).post("/documents", paper(car.id)).expect(201),
    );
    const people = {
      CO_OWNER: await person("Priya Nair"),
      ADMIN: await person("Rahul Verma"),
      DRIVER: await person("Sana Iyer"),
      VIEWER: await person("Dev Rao"),
      nobody: await person("Mallory"),
    };
    for (const role of ["CO_OWNER", "ADMIN", "DRIVER", "VIEWER"] as const) {
      await join(car.id, people[role], role);
    }
    const v = `/vehicles/${car.id}`;
    // Expected answers for: co-owner, admin, driver, viewer, someone it isn't shared with.
    const table: [string, (p: Person, n: number) => request.Test, number[]][] = [
      ["read the vehicle", (p) => as(p).get(v), [200, 200, 200, 200, 404]],
      ["read fill-ups", (p) => as(p).get(`${v}/fuel-entries`), [200, 200, 200, 200, 404]],
      [
        "read a fill-up",
        (p) => as(p).get(`${v}/fuel-entries/${mine.id}`),
        [200, 200, 200, 200, 404],
      ],
      [
        "read documents",
        (p) => as(p).get(`/documents?vehicleId=${car.id}`),
        [200, 200, 200, 403, 404],
      ],
      ["read a document", (p) => as(p).get(`/documents/${doc.id}`), [200, 200, 200, 403, 404]],
      [
        "read budgets",
        (p) => as(p).get(`/expense-budgets?vehicleId=${car.id}`),
        [200, 200, 403, 403, 404],
      ],
      [
        "read loans",
        (p) => as(p).get(`/vehicle-loans?vehicleId=${car.id}`),
        [200, 200, 403, 403, 404],
      ],
      [
        "read the ownership cost",
        (p) => as(p).get(`/expenses/ownership?vehicleId=${car.id}`),
        [200, 200, 403, 403, 404],
      ],
      [
        "read the dashboard",
        (p) => as(p).get(`/dashboard/overview?vehicleId=${car.id}`),
        [200, 200, 200, 200, 404],
      ],
      ["use the assistant", (p) => as(p).get(`${v}/assistant`), [200, 200, 200, 403, 404]],
      [
        "add a fill-up",
        (p, n) => as(p).post(`${v}/fuel-entries`, fill(8300 + n)),
        [201, 201, 201, 403, 404],
      ],
      ["add an expense", (p) => as(p).post("/expenses", cost(car.id)), [201, 201, 201, 403, 404]],
      [
        "add a service",
        (p) => as(p).post(`${v}/service-records`, service),
        [201, 201, 201, 403, 404],
      ],
      [
        "add a document",
        (p) => as(p).post("/documents", paper(car.id, "PUC")),
        [201, 201, 403, 403, 404],
      ],
      [
        "add a budget",
        (p) => as(p).post("/expense-budgets", { vehicleId: car.id, amount: "8000" }),
        [201, 409, 403, 403, 404],
      ],
      [
        "edit the owner's fill-up",
        (p) => as(p).patch(`${v}/fuel-entries/${mine.id}`, { notes: "x" }),
        [200, 200, 403, 403, 404],
      ],
      ["edit the vehicle", (p) => as(p).patch(v, { color: "Red" }), [200, 403, 403, 403, 404]],
      ["archive the vehicle", (p) => as(p).post(`${v}/archive`), [200, 403, 403, 403, 404]],
      ["bring it back", (p) => as(p).post(`${v}/restore`), [200, 403, 403, 403, 404]],
      ["see invitations", (p) => as(p).get(`${v}/invitations`), [200, 200, 403, 403, 404]],
      ["see members", (p) => as(p).get(`${v}/members`), [200, 200, 200, 200, 404]],
      ["see the history", (p) => as(p).get(`${v}/activity`), [200, 200, 200, 200, 404]],
      [
        "offer a transfer",
        (p) => as(p).post("/vehicle-transfers", { vehicleId: car.id, email: `x@${DOMAIN}` }),
        [403, 403, 403, 403, 404],
      ],
      ["delete the vehicle", (p) => as(p).delete(v), [404, 404, 404, 404, 404]],
    ];
    const answers: Record<string, number[]> = {};
    for (const [name, call] of table) {
      answers[name] = [];
      for (const [n, one] of Object.values(people).entries()) {
        answers[name].push((await call(one, n)).status);
      }
    }
    expect(answers).toEqual(
      Object.fromEntries(table.map(([name, , expected]) => [name, expected])),
    );

    // Hidden, not just refused: papers' numbers and what was paid for the car.
    const seen = async (p: Person) => dataOf<Vehicle>(await as(p).get(v).expect(200));
    expect(await seen(people.ADMIN)).toMatchObject({
      vin: "MA3EYD81S00123456",
      purchasePrice: "1250000.00",
      access: { role: "ADMIN", ownerName: "Arjun Mehta", memberCount: 4 },
    });
    expect(await seen(people.DRIVER)).toMatchObject({
      vin: "MA3EYD81S00123456",
      purchasePrice: null,
    });
    expect(await seen(people.VIEWER)).toMatchObject({ vin: null, purchasePrice: null });
    expect(await seen(owner)).toMatchObject({ access: { role: "OWNER", ownerName: null } });
    const board = await as(people.VIEWER)
      .get(`/dashboard/overview?vehicleId=${car.id}`)
      .expect(200);
    expect(JSON.stringify(board.body)).not.toContain(doc.id);
    const search = async (p: Person) =>
      JSON.stringify(
        dataOf<SearchResult[]>(await as(p).get("/search?q=Insurance").expect(200)),
      ).includes(doc.id);
    expect(await search(people.DRIVER)).toBe(true);
    expect(await search(people.VIEWER)).toBe(false);
    expect(await search(people.nobody)).toBe(false);
  }, 60_000);

  it("keeps a member to the one vehicle, whatever ids they send", async () => {
    const owner = await person("Arjun Mehta");
    const admin = await person("Priya Nair");
    const shared = await addVehicle(owner);
    const secret = await addVehicle(owner, "Brezza");
    const own = await addVehicle(admin, "Swift");
    await join(shared.id, admin, "ADMIN");
    const hidden = dataOf<FuelEntry>(
      await as(owner).post(`/vehicles/${secret.id}/fuel-entries`, fill()).expect(201),
    );
    const hiddenCost = dataOf<{ id: string }>(
      await as(owner).post("/expenses", cost(secret.id)).expect(201),
    );
    const cost1 = dataOf<{ id: string }>(
      await as(owner).post("/expenses", cost(shared.id)).expect(201),
    );
    const licence = dataOf<{ id: string }>(
      await as(owner).post("/documents", paper(null)).expect(201),
    );

    await as(admin).get(`/vehicles/${secret.id}`).expect(404);
    await as(admin).get(`/vehicles/${secret.id}/fuel-entries`).expect(404);
    // Another vehicle's record under the shared vehicle's address.
    await as(admin).get(`/vehicles/${shared.id}/fuel-entries/${hidden.id}`).expect(404);
    await as(admin).delete(`/vehicles/${shared.id}/fuel-entries/${hidden.id}`).expect(404);
    await as(admin).get(`/expenses/${hiddenCost.id}`).expect(404);
    await as(admin).get(`/documents/${licence.id}`).expect(404);
    const filtered = await as(admin).get(`/expenses?vehicleId=${secret.id}`).expect(200);
    expect(dataOf<unknown[]>(filtered)).toEqual([]);
    await as(admin).post("/expenses", cost(secret.id)).expect(404);
    // Ids of both vehicles together.
    await as(admin).post("/expenses/bulk/delete", { ids: [cost1.id, hiddenCost.id] });
    expect(await prisma.expense.count({ where: { id: { in: [cost1.id, hiddenCost.id] } } })).toBe(
      2,
    );
    // Moving a shared record out, or splitting it onto another of the owner's vehicles.
    for (const allocation of [
      { mode: "single", vehicleId: own.id },
      { mode: "single", vehicleId: secret.id },
    ]) {
      const { status } = await as(admin).patch(`/expenses/${cost1.id}`, { allocation });
      expect([403, 404]).toContain(status);
    }
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: cost1.id } })).vehicleId).toBe(
      shared.id,
    );
    const insurance = dataOf<{ id: string }>(
      await as(owner)
        .post("/documents", { ...paper(shared.id), type: "DRIVING_LICENCE" })
        .expect(201),
    );
    const moved = await as(admin).patch(`/documents/${insurance.id}`, { vehicleId: null });
    expect([403, 404]).toContain(moved.status);
    // Lists without a vehicle stay the member's own.
    const all = dataOf<{ id: string }[]>(await as(admin).get("/expenses").expect(200));
    expect(all).toEqual([]);
    const garage = dataOf<Vehicle[]>(await as(admin).get("/vehicles").expect(200));
    expect(garage.map((v) => v.id).sort()).toEqual([own.id, shared.id].sort());
  });

  it("records who did it, and lets a driver change only their own", async () => {
    const owner = await person("Arjun Mehta");
    const driver = await person("Priya Nair");
    const car = await addVehicle(owner);
    await join(car.id, driver, "DRIVER");
    const url = `/vehicles/${car.id}/fuel-entries`;
    const entry = dataOf<FuelEntry>(
      await as(driver)
        .post(url, fill(8200, { createdById: owner.id, userId: driver.id }))
        .expect(201),
    );
    expect(entry).toMatchObject({ createdById: driver.id, updatedById: null });
    // It's the owner's vehicle, so the owner's record; and the fuel expense that follows it too.
    expect(await prisma.expense.findFirstOrThrow({ where: { sourceId: entry.id } })).toMatchObject({
      userId: owner.id,
      createdById: driver.id,
    });
    const edited = dataOf<FuelEntry>(
      await as(owner).patch(`${url}/${entry.id}`, { notes: "Checked" }).expect(200),
    );
    expect(edited).toMatchObject({ createdById: driver.id, updatedById: owner.id });

    const theirs = dataOf<FuelEntry>(await as(owner).post(url, fill(8300)).expect(201));
    await as(driver).patch(`${url}/${theirs.id}`, { notes: "Mine now" }).expect(403);
    await as(driver).delete(`${url}/${theirs.id}`).expect(403);
    await as(driver).delete(`${url}/${entry.id}`).expect(204);

    const history = dataOf<VehicleActivity[]>(
      await as(owner).get(`/vehicles/${car.id}/activity`).expect(200),
    );
    expect(
      history.map(({ action, area, actor, amount }) => [action, area, actor?.name, amount]),
    ).toEqual([
      ["deleted", "fuel", "Priya Nair", "3000.00"],
      ["created", "fuel", "Arjun Mehta", "3000.00"],
      ["updated", "fuel", "Arjun Mehta", "3000.00"],
      ["created", "fuel", "Priya Nair", "3000.00"],
    ]);
  });

  it("invites by email, and only that account can join, once", async () => {
    const owner = await person("Arjun Mehta");
    const priya = await person("Priya Nair");
    const mallory = await person("Mallory");
    const car = await addVehicle(owner);
    const invite = (p: Person, email: string, role: MemberRole) =>
      as(p).post(`/vehicles/${car.id}/invitations`, { email, role });

    const sent = dataOf<VehicleInvitation>(
      await invite(owner, priya.email.toUpperCase(), "ADMIN").expect(201),
    );
    const token = sent.link!.split("#token=")[1]!;
    expect((await lastEmail(priya.email)).text).toContain(sent.link!);
    const stored = await prisma.vehicleInvitation.findUniqueOrThrow({ where: { id: sent.id } });
    expect(JSON.stringify(stored)).not.toContain(token);
    // The same answer for an address nobody uses.
    const ghost = dataOf<VehicleInvitation>(
      await invite(owner, `ghost-${randomUUID()}@${DOMAIN}`, "VIEWER").expect(201),
    );
    expect(Object.keys(ghost).sort()).toEqual(Object.keys(sent).sort());
    await invite(owner, priya.email, "VIEWER").expect(409);
    await invite(owner, owner.email, "VIEWER").expect(409);
    await as(owner)
      .post(`/vehicles/${car.id}/invitations`, { email: mallory.email, role: "OWNER" })
      .expect(400);

    // Holding the link, or knowing the id, isn't enough.
    await as(mallory).post("/vehicle-invitations/lookup", { token }).expect(403);
    await as(mallory).post(`/vehicle-invitations/${sent.id}/accept`).expect(404);
    await as(mallory).post(`/vehicle-invitations/${sent.id}/revoke`).expect(404);
    await as(priya).get(`/vehicles/${car.id}`).expect(404);

    // A fresh link replaces the old one, a minute later at the earliest.
    await as(owner).post(`/vehicle-invitations/${sent.id}/resend`).expect(429);
    await prisma.vehicleInvitation.update({
      where: { id: sent.id },
      data: { sentAt: new Date(Date.now() - 120_000) },
    });
    const again = dataOf<VehicleInvitation>(
      await as(owner).post(`/vehicle-invitations/${sent.id}/resend`).expect(200),
    );
    await as(priya).post("/vehicle-invitations/lookup", { token }).expect(404);
    const opened = await as(priya)
      .post("/vehicle-invitations/lookup", { token: again.link!.split("#token=")[1] })
      .expect(200);
    expect(dataOf<VehicleInvitation>(opened)).toMatchObject({
      id: sent.id,
      invitedBy: "Arjun Mehta",
      role: "ADMIN",
      link: null,
    });
    const inbox = async (p: Person) =>
      dataOf<NotificationItem[]>(await as(p).get("/notifications").expect(200)).map((n) => n.kind);
    expect(await inbox(priya)).toEqual(["share.invited"]);

    // Two taps at once: one membership, told once.
    const taps = await Promise.all(
      [1, 2].map(() => as(priya).post(`/vehicle-invitations/${sent.id}/accept`)),
    );
    expect(taps.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await prisma.vehicleMember.count({ where: { vehicleId: car.id } })).toBe(1);
    expect(await inbox(owner)).toEqual(["share.joined"]);

    // An admin manages drivers and viewers, not admins or above, nor their own role.
    await invite(priya, mallory.email, "ADMIN").expect(403);
    const low = dataOf<VehicleInvitation>(await invite(priya, mallory.email, "DRIVER").expect(201));
    const members = `/vehicles/${car.id}/members`;
    await as(priya).patch(`${members}/${priya.id}`, { role: "CO_OWNER" }).expect(403);
    await as(priya).delete(`${members}/${owner.id}`).expect(409);
    // The one who sent it lost the right to: it no longer opens the door.
    await as(owner).patch(`${members}/${priya.id}`, { role: "DRIVER" }).expect(204);
    await as(mallory).post(`/vehicle-invitations/${low.id}/accept`).expect(409);
    await as(owner).post(`/vehicle-invitations/${low.id}/revoke`).expect(200);
    await as(mallory).post(`/vehicle-invitations/${low.id}/accept`).expect(409);

    const late = dataOf<VehicleInvitation>(
      await invite(owner, mallory.email, "VIEWER").expect(201),
    );
    await prisma.vehicleInvitation.update({
      where: { id: late.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await as(mallory).post(`/vehicle-invitations/${late.id}/accept`).expect(409);
    const fresh = dataOf<VehicleInvitation>(
      await invite(owner, mallory.email, "VIEWER").expect(201),
    );
    await as(mallory).post(`/vehicle-invitations/${fresh.id}/reject`).expect(200);
    await as(mallory).get(`/vehicles/${car.id}`).expect(404);

    const people = dataOf<VehicleMember[]>(await as(priya).get(members).expect(200));
    expect(people.map(({ name, role, you }) => [name, role, you])).toEqual([
      ["Arjun Mehta", "OWNER", false],
      ["Priya Nair", "DRIVER", true],
    ]);
  }, 30_000);

  it("ends everything at once when someone is removed or leaves", async () => {
    const owner = await person("Arjun Mehta");
    const priya = await person("Priya Nair");
    const dev = await person("Dev Rao");
    const car = await addVehicle(owner);
    await join(car.id, priya, "DRIVER");
    await join(car.id, dev, "VIEWER");
    await as(priya)
      .post("/reminders", { title: "Wash it", dueDate: addDays(today, 5), vehicleId: car.id })
      .expect(201);
    const entry = dataOf<FuelEntry>(
      await as(priya).post(`/vehicles/${car.id}/fuel-entries`, fill()).expect(201),
    );
    await as(dev).delete(`/vehicles/${car.id}/members/${priya.id}`).expect(403);
    await as(owner).delete(`/vehicles/${car.id}/members/${priya.id}`).expect(204);
    // The same signed-in session, straight away.
    await as(priya).get(`/vehicles/${car.id}`).expect(404);
    await as(priya)
      .patch(`/vehicles/${car.id}/fuel-entries/${entry.id}`, { notes: "x" })
      .expect(404);
    expect(dataOf<Vehicle[]>(await as(priya).get("/vehicles").expect(200))).toEqual([]);
    expect(await prisma.reminder.count({ where: { userId: priya.id } })).toBe(0);
    expect(
      dataOf<NotificationItem[]>(await as(priya).get("/notifications").expect(200)),
    ).toMatchObject([{ kind: "share.removed", vehicle: null }]);
    // What they added stays, still theirs by name.
    expect(
      dataOf<FuelEntry>(await as(owner).get(`/vehicles/${car.id}/fuel-entries/${entry.id}`)),
    ).toMatchObject({ createdById: priya.id });
    await as(dev).delete(`/vehicles/${car.id}/members/${dev.id}`).expect(204);
    await as(dev).get(`/vehicles/${car.id}`).expect(404);
    await as(owner).delete(`/vehicles/${car.id}/members/${owner.id}`).expect(409);
  });

  it("gives the vehicle a new owner in place: same id, records and authors", async () => {
    const owner = await person("Arjun Mehta");
    const driver = await person("Sana Iyer");
    const buyer = await person("Priya Nair");
    const car = await addVehicle(owner);
    const other = await addVehicle(owner, "Brezza");
    await join(car.id, driver, "DRIVER");
    const entry = dataOf<FuelEntry>(
      await as(driver).post(`/vehicles/${car.id}/fuel-entries`, fill()).expect(201),
    );
    const custom = dataOf<{ id: string }>(
      await as(owner)
        .post("/expense-categories", { name: "Detailing", icon: "wrench", costClass: "OPERATING" })
        .expect(201),
    );
    const custom1 = dataOf<{ id: string }>(
      await as(owner)
        .post("/expenses", cost(car.id, { categoryId: custom.id }))
        .expect(201),
    );
    await as(owner)
      .post("/expenses", {
        ...cost(car.id, { title: "Split toll" }),
        allocation: {
          mode: "shared",
          split: "equal",
          vehicles: [{ vehicleId: car.id }, { vehicleId: other.id }],
        },
      })
      .expect(201);
    await as(owner)
      .post(`/vehicles/${car.id}/service-records`, { ...service, providerName: "Speed Motors" })
      .expect(201);
    await as(owner).post("/documents", paper(car.id)).expect(201);
    const before = await prisma.fuelEntry.findUniqueOrThrow({ where: { id: entry.id } });
    const count = () => prisma.expense.count({ where: { vehicleId: car.id } });
    const expenses = await count();

    const offer = () =>
      as(owner).post("/vehicle-transfers", {
        vehicleId: car.id,
        email: buyer.email,
        keepAccessAs: "VIEWER",
        keepMembers: true,
      });
    const offers = await Promise.all([offer(), offer()]);
    expect(offers.map((res) => res.status).sort()).toEqual([201, 409]);
    const sent = dataOf<VehicleTransfer>(offers.find((res) => res.status === 201)!);
    expect(sent).toMatchObject({ keepAccessAs: "VIEWER", membersKept: 1 });
    // Nothing changes until it's accepted.
    await as(buyer).get(`/vehicles/${car.id}`).expect(404);

    const accept = () =>
      as(buyer).post(`/vehicle-transfers/${sent.id}/accept`, { code: sent.code });
    const accepts = await Promise.all([accept(), accept()]);
    expect(accepts.map((res) => res.status).sort()).toEqual([200, 409]);

    expect(dataOf<Vehicle>(await as(buyer).get(`/vehicles/${car.id}`).expect(200))).toMatchObject({
      id: car.id,
      access: { role: "OWNER", memberCount: 2 },
    });
    expect(
      dataOf<Vehicle>(await as(owner).get(`/vehicles/${car.id}`).expect(200)).access,
    ).toMatchObject({ role: "VIEWER", ownerName: "Priya Nair" });
    await as(owner).post(`/vehicles/${car.id}/fuel-entries`, fill(8400)).expect(403);
    await as(driver).post(`/vehicles/${car.id}/fuel-entries`, fill(8500)).expect(201);
    // The record is the same row: id, author and dates.
    expect(await prisma.fuelEntry.findUniqueOrThrow({ where: { id: entry.id } })).toEqual({
      ...before,
      userId: buyer.id,
    });
    expect(await count()).toBe(expenses + 1); // the driver's new fill-up
    for (const table of VEHICLE_RECORD_TABLES) {
      const [row] = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*) AS n FROM "${table}" WHERE vehicle_id = $1::uuid AND user_id <> $2::uuid`,
        car.id,
        buyer.id,
      );
      expect([table, Number(row!.n)]).toEqual([table, 0]);
    }
    // The sender's own lists don't follow: the new owner has their own category and workshop.
    const moved = await prisma.expense.findUniqueOrThrow({
      where: { id: custom1.id },
      include: { category: true },
    });
    expect(moved.category).toMatchObject({ userId: buyer.id, name: "Detailing" });
    const visit = await prisma.serviceRecord.findFirstOrThrow({
      where: { vehicleId: car.id },
      include: { provider: true },
    });
    expect(visit.provider).toMatchObject({ userId: buyer.id, name: "Speed Motors" });
    // The split cost: each vehicle keeps its share, no longer tied together.
    const shares = await prisma.expense.findMany({
      where: { title: "Split toll", vehicleId: { in: [car.id, other.id] } },
    });
    expect(shares.map((row) => [row.amount.toFixed(2), row.sharedGroupId])).toEqual([
      ["225.00", null],
      ["225.00", null],
    ]);
    const kinds = dataOf<NotificationItem[]>(
      await as(owner).get("/notifications?pageSize=100").expect(200),
    ).filter((n) => n.kind.startsWith("transfer."));
    expect(kinds.map((n) => n.kind)).toEqual(["transfer.accepted"]);
    const [last] = dataOf<VehicleActivity[]>(
      await as(buyer).get(`/vehicles/${car.id}/activity?pageSize=2`).expect(200),
    ).filter((row) => row.area === "sharing");
    expect(last).toMatchObject({ action: "transfer.completed", actor: { name: "Priya Nair" } });
  }, 30_000);

  it("hands over every table that holds a vehicle's records", async () => {
    // A new table with both columns must be added to the handover, or named here as personal.
    const personal = [
      "assistant_questions",
      "attachments", // moved with its own rule
      "notifications",
      "reminders",
      "vehicle_members",
    ];
    const rows = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name IN ('user_id', 'vehicle_id')
      GROUP BY table_name HAVING count(*) = 2 ORDER BY table_name`;
    expect(rows.map((row) => row.table_name)).toEqual(
      [...VEHICLE_RECORD_TABLES, ...personal].sort(),
    );
  });
});
