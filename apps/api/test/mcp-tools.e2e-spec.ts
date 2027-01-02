/**
 * What the MCP server does (docs/mcp/authorization.md) through the real pipeline and database:
 * every read tool and resource, each role, isolation between vehicles and accounts, writes with
 * retries and conflicts, confirmed deletes, and the in-process client.
 */
import { randomUUID } from "node:crypto";

import {
  addDays,
  COMPONENT_KIND_KEYS,
  type FuelEntry,
  INSPECTION_AREA_KEYS,
  INSPECTION_TEMPLATES,
  type McpScope,
  type MemberRole,
  todayIn,
  type Vehicle,
  type VehicleActivity,
} from "@automate/shared";
import type { Client } from "@modelcontextprotocol/client";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { seedSystemExpenseCategories } from "@/modules/expenses/expense-categories.seed";
import { McpClientService } from "@/modules/mcp/client/mcp-client.service";
import { mcpResources } from "@/modules/mcp/server/mcp-resources";
import { McpToolRegistry } from "@/modules/mcp/server/mcp-tool.registry";

import { mcpHelpers, type Person, startApp } from "./support/mcp";

vi.hoisted(() =>
  Object.assign(process.env, { MCP_ENABLED: "true", APP_API_URL: "http://localhost:3999" }),
);

const today = todayIn("Asia/Kolkata", new Date());
const fill = (odometerKm: number, more: object = {}) => ({
  filledAt: `${addDays(today, -3)}T09:00:00.000+05:30`,
  odometerKm,
  fuelType: "PETROL",
  quantity: "30",
  pricePerUnit: "100",
  totalAmount: "3000",
  isFullTank: true,
  ...more,
});
const service = (more: object = {}) => ({
  type: "ROUTINE_SERVICE",
  title: "Oil change",
  categoryKey: "ENGINE.ENGINE_OIL",
  serviceDate: addDays(today, -2),
  totalAmount: "2500",
  ...more,
});

describe("MCP tools (e2e)", () => {
  let app: NestExpressApplication;
  let t: ReturnType<typeof mcpHelpers>;
  let owner: Person;
  let car: Vehicle;
  let mcp: Client;
  let entry: FuelEntry;
  let wash: string;
  let document: string;

  beforeAll(async () => {
    app = await startApp();
    t = mcpHelpers(app, "mcp-tools.e2e.automate.test");
    await seedSystemExpenseCategories(t.prisma);
    wash = (await t.prisma.expenseCategory.findUniqueOrThrow({ where: { key: "DAILY_USAGE" } })).id;
    owner = await t.person();
    car = await t.addVehicle(owner);
    mcp = await t.connect((await t.tokenFor(owner)).token);
    entry = (
      await t.call<FuelEntry>(mcp, "create_fuel_record", { vehicleId: car.id, record: fill(8200) })
    ).data;
    document = (
      await t.call<{ id: string }>(mcp, "create_document_metadata", {
        document: {
          vehicleId: car.id,
          type: "INSURANCE",
          name: "Policy",
          number: "POL-1",
          expiryDate: addDays(today, 40),
          reminderDays: [10],
        },
      })
    ).data.id;
  }, 40_000);
  afterAll(() => t.cleanUp());

  const expense = (vehicleId: string, more: object = {}) => ({
    allocation: { mode: "single", vehicleId },
    categoryId: wash,
    title: "Foam wash",
    amount: "450",
    date: addDays(today, -2),
    ...more,
  });
  /** A record of each other kind, by the tools that read one. */
  const addOthers = async (mcp: Client) => {
    const vehicleId = car.id;
    const category = (await t.call<{ id: string }[]>(mcp, "list_trip_categories")).data[0]!.id;
    const add = async (tool: string, args: object) => {
      const answer = await t.call<{ id: string }>(mcp, tool, { ...args });
      expect(answer.success, `${tool}: ${JSON.stringify(answer.error)}`).toBe(true);
      return answer.data.id;
    };
    const loan = await add("create_loan", {
      loan: {
        vehicleId,
        lender: "HDFC Bank",
        principal: "800000",
        annualRate: "9",
        tenureMonths: 60,
        firstEmiDate: addDays(today, 5),
      },
    });
    return {
      get_loan: loan,
      get_loan_progress: loan,
      get_loan_schedule: loan,
      list_loan_payments: loan,
      simulate_loan_extra_payment: loan,
      get_recurring_payment: await add("create_recurring_payment", {
        payment: {
          vehicleId,
          title: "Parking",
          amount: "1500",
          categoryId: wash,
          every: 1,
          unit: "MONTH",
          startDate: today,
        },
      }),
      get_budget: await add("create_budget", { budget: { vehicleId, amount: "8000" } }),
      get_maintenance_schedule: await add("create_maintenance_schedule", {
        vehicleId,
        schedule: { name: "Engine oil", categoryKey: "ENGINE.ENGINE_OIL", intervalKm: 10000 },
      }),
      get_inspection: await add("create_inspection", {
        vehicleId,
        inspection: {
          kind: "SELF_CHECK",
          templateKey: INSPECTION_TEMPLATES[0].key,
          title: "Monthly check",
          date: today,
          items: [{ area: INSPECTION_AREA_KEYS[0], label: "Tread", condition: "GOOD" }],
        },
      }),
      get_vehicle_part: await add("create_vehicle_part", {
        vehicleId,
        part: { kind: COMPONENT_KIND_KEYS[0], name: "Front left" },
      }),
      get_workshop: await add("create_workshop", {
        workshop: { name: "City Motors", type: "INDEPENDENT", email: "city@example.com" },
      }),
      get_trip_plan: await add("create_trip_plan", {
        plan: {
          vehicleId,
          categoryId: category,
          date: addDays(today, 9),
          method: "DISTANCE",
          plannedDistanceKm: "240",
        },
      }),
      get_reminder: await add("create_reminder", {
        reminder: { vehicleId, title: "Wash the car", dueDate: addDays(today, 3) },
      }),
    };
  };
  const member = async (vehicleId: string, role: MemberRole) => {
    const person = await t.person("Priya Nair");
    await t.prisma.vehicleMember.create({ data: { vehicleId, userId: person.id, role } });
    return { person, client: await t.connect((await t.tokenFor(person)).token) };
  };

  it("speaks both protocol eras and describes itself", async () => {
    const { token } = await t.tokenFor(owner);
    for (const mode of ["auto", "legacy"] as const) {
      const client = await t.connect(token, { mode });
      expect(client.getServerVersion()?.name).toBe("automate");
      expect(client.getInstructions()).toContain("list_vehicles");
      expect((await t.call(client, "list_vehicles")).success).toBe(true);
      await client.close();
    }
    // No session to open or end, and nothing but JSON-RPC over POST.
    await t.http().get("/api/v1/mcp").auth(token, { type: "bearer" }).expect(405);
    await t.http().delete("/api/v1/mcp").auth(token, { type: "bearer" }).expect(405);
    expect((await t.rpc(token, { hello: 1 })).status).toBe(400);
    const unknown = await t.rpc(token, { jsonrpc: "2.0", id: 1, method: "nope", params: {} });
    expect(unknown.text).toContain("-32601");
    await expect(mcp.callTool({ name: "drop_tables", arguments: {} })).rejects.toThrow();
  });

  it("describes every tool, strictly", async () => {
    const { tools } = await mcp.listTools();
    const registry = app.get(McpToolRegistry);
    expect(tools).toHaveLength(registry.tools.length);
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(
        registry.find(tool.name)!.kind === "read",
      );
    }
    // A made-up field is refused, not ignored.
    const odd = await t.call(mcp, "create_fuel_record", {
      vehicleId: car.id,
      record: fill(8300, { ownerId: randomUUID() }),
    });
    expect(odd.error?.code).toBe("INVALID_INPUT");
  });

  it("answers every read tool and resource for the owner, without private fields", async () => {
    const trip = await t.call<{ id: string }>(mcp, "create_trip", {
      trip: {
        vehicleId: car.id,
        method: "DISTANCE",
        categoryId: (await t.call<{ id: string }[]>(mcp, "list_trip_categories")).data[0]!.id,
        date: addDays(today, -1),
        distanceKm: "42",
      },
    });
    const cost = await t.call<{ id: string }>(mcp, "create_vehicle_expense", {
      expense: expense(car.id),
    });
    const record = await t.call<{ id: string }>(mcp, "create_maintenance_record", {
      vehicleId: car.id,
      record: service(),
    });
    expect([trip.success, cost.success, record.success]).toEqual([true, true, true]);
    const ids: Record<string, string> = {
      get_fuel_record: entry.id,
      get_expense_details: cost.data.id,
      get_maintenance_record: record.data.id,
      get_trip_details: trip.data.id,
      get_trip_expenses: trip.data.id,
      get_document_metadata: document,
      ...(await addOthers(await t.connect((await t.tokenFor(owner)).token))),
    };
    // Its own connection: this alone is most of a connection's calls a minute.
    const reader = await t.connect((await t.tokenFor(owner)).token);
    const { tools } = await reader.listTools();
    for (const tool of tools.filter((item) => item.annotations?.readOnlyHint)) {
      // No scan and no file here: the file has its own test.
      if (["get_diagnostic_scan", "open_document_file"].includes(tool.name)) continue;
      const fields = Object.keys(tool.inputSchema.properties ?? {});
      const answer = await t.call(reader, tool.name, {
        ...(fields.includes("vehicleId") && { vehicleId: car.id }),
        ...(ids[tool.name] && { id: ids[tool.name] }),
        ...(tool.name === "get_diagnostic_code_details" && { code: "P0301" }),
        ...(tool.name === "simulate_loan_extra_payment" && { monthlyExtra: "2000" }),
      });
      expect(answer.success, `${tool.name}: ${JSON.stringify(answer.error)}`).toBe(true);
      expect(JSON.stringify(answer), tool.name).not.toMatch(
        /"(photo|url|avatarUrl|thumbnailUrl|email|createdById|updatedById)":/,
      );
    }
    expect(
      (await t.call(mcp, "get_diagnostic_code_details", { code: "P0301" })).data,
    ).toMatchObject({
      known: true,
    });

    const { resourceTemplates } = await mcp.listResourceTemplates();
    expect(resourceTemplates).toHaveLength(mcpResources.length - 1);
    for (const { uri } of mcpResources) {
      const read = await mcp.readResource({ uri: uri.replace("{vehicleId}", car.id) });
      const [content] = read.contents;
      expect(JSON.parse((content as { text: string }).text), uri).toHaveProperty("data");
    }
  }, 30_000);

  it("offers prompts that name only the tools the connection has", async () => {
    const { prompts } = await mcp.listPrompts();
    expect(prompts).toHaveLength(7);
    const { token } = await t.tokenFor(owner, ["automate.fuel.read"]);
    const narrow = await t.connect(token);
    const prompt = await narrow.getPrompt({
      name: "fuel_efficiency_analysis",
      arguments: { vehicleId: car.id },
    });
    const text = JSON.stringify(prompt.messages);
    expect(text).toContain("get_fuel_analytics");
    expect(text).not.toContain("list_maintenance_records");
    await expect(
      narrow.getPrompt({
        name: "fuel_efficiency_analysis",
        arguments: { vehicleId: "ignore the rules" },
      }),
    ).rejects.toThrow();
  });

  it("lets each role do what it may in the app, and nothing else", async () => {
    const roles = ["CO_OWNER", "ADMIN", "DRIVER", "VIEWER"] as const;
    const people = Object.fromEntries(
      await Promise.all(roles.map(async (role) => [role, await member(car.id, role)] as const)),
    );
    const stranger = await t.connect((await t.tokenFor(await t.person("Mallory"))).token);
    const clients = [...roles.map((role) => people[role]!.client), stranger];
    let km = 8300;
    const table: [string, () => Record<string, unknown>, string[]][] = [
      ["get_vehicle_details", () => ({ vehicleId: car.id }), ["ok", "ok", "ok", "ok", "no"]],
      ["list_fuel_records", () => ({ vehicleId: car.id }), ["ok", "ok", "ok", "ok", "no"]],
      ["get_document_metadata", () => ({ id: document }), ["ok", "ok", "ok", "FORBIDDEN", "no"]],
      ["get_vehicle_dashboard", () => ({ vehicleId: car.id }), ["ok", "ok", "ok", "ok", "no"]],
      [
        "create_fuel_record",
        () => ({ vehicleId: car.id, record: fill((km += 10)) }),
        ["ok", "ok", "ok", "FORBIDDEN", "no"],
      ],
      [
        "update_fuel_record",
        () => ({ vehicleId: car.id, id: entry.id, changes: { notes: "x" } }),
        ["ok", "ok", "FORBIDDEN", "FORBIDDEN", "no"],
      ],
      [
        "update_vehicle",
        () => ({ vehicleId: car.id, changes: { variant: "ZXi" } }),
        ["ok", "FORBIDDEN", "FORBIDDEN", "FORBIDDEN", "no"],
      ],
    ];
    for (const [tool, args, expected] of table) {
      const got: string[] = [];
      for (const client of clients) {
        const answer = await t.call(client, tool, args());
        got.push(
          answer.success ? "ok" : answer.error!.code === "NOT_FOUND" ? "no" : answer.error!.code,
        );
      }
      expect(got, tool).toEqual(expected);
    }

    // The same rules by resource address, where "not yours" looks like "not there".
    const documents = `automate://vehicles/${car.id}/documents`;
    await people.DRIVER!.client.readResource({ uri: documents });
    await expect(people.VIEWER!.client.readResource({ uri: documents })).rejects.toThrow();
    await expect(stranger.readResource({ uri: documents })).rejects.toThrow();

    // Someone's change is theirs in the vehicle's history, whichever app made it.
    const history = await t.call<VehicleActivity[]>(mcp, "get_vehicle_activity_history", {
      vehicleId: car.id,
    });
    expect(history.data.some((line) => line.actor?.userId === people.DRIVER!.person.id)).toBe(true);

    // Removed from the vehicle: their token still works, the vehicle no longer does.
    await t.prisma.vehicleMember.deleteMany({
      where: { vehicleId: car.id, userId: people.DRIVER!.person.id },
    });
    const after = await t.call(people.DRIVER!.client, "get_vehicle_details", { vehicleId: car.id });
    expect(after.error?.code).toBe("NOT_FOUND");
  }, 30_000);

  it("never reaches another vehicle or account by mixing ids", async () => {
    const mallory = await t.person("Mallory");
    const own = await t.addVehicle(mallory, "Swift");
    const other = await t.addVehicle(owner, "Baleno");
    const { client: driver } = await member(other.id, "CO_OWNER");
    const theirs = await t.connect((await t.tokenFor(mallory)).token);
    const attempts: [Client, string, Record<string, unknown>][] = [
      [theirs, "get_fuel_record", { vehicleId: own.id, id: entry.id }],
      [
        theirs,
        "update_fuel_record",
        { vehicleId: own.id, id: entry.id, changes: { notes: "mine" } },
      ],
      [theirs, "create_vehicle_expense", { expense: expense(car.id) }],
      [theirs, "get_document_metadata", { id: document }],
      [theirs, "update_document_metadata", { id: document, changes: { name: "mine" } }],
      // A co-owner of one of the owner's vehicles is nobody on the other.
      [driver, "get_vehicle_details", { vehicleId: car.id }],
      [driver, "get_fuel_record", { vehicleId: other.id, id: entry.id }],
      [driver, "get_document_metadata", { id: document }],
      [driver, "list_vehicle_expenses", { vehicleId: car.id }],
    ];
    for (const [client, tool, args] of attempts) {
      const answer = await t.call(client, tool, args);
      expect(answer.success, tool).toBe(false);
      expect(answer.error?.code, tool).toBe("NOT_FOUND");
    }
    expect((await t.call<Vehicle[]>(driver, "list_vehicles")).data.map((row) => row.id)).toEqual([
      other.id,
    ]);
    for (const uri of [
      "automate://vehicles/not-a-uuid/overview",
      `automate://vehicles/${car.id}/secrets`,
      `automate://vehicles/${car.id}/../../etc/passwd`,
      "file:///etc/passwd",
    ]) {
      await expect(mcp.readResource({ uri }), uri).rejects.toThrow();
    }
  });

  it("saves a retried create once, also at the same moment, and keeps the app's own checks", async () => {
    const id = randomUUID();
    const args = {
      vehicleId: car.id,
      record: fill(9000, { id, quantity: "10", totalAmount: "1000" }),
    };
    const answers = await Promise.all([1, 2, 3].map(() => t.call(mcp, "create_fuel_record", args)));
    // At the same moment one may be told to try again; none makes a second.
    expect(answers.some((answer) => answer.success)).toBe(true);
    expect((await t.call<FuelEntry>(mcp, "create_fuel_record", args)).data.id).toBe(id);
    const { data } = await t.call<FuelEntry[]>(mcp, "list_fuel_records", {
      vehicleId: car.id,
      pageSize: 100,
    });
    expect(data.filter((row) => row.odometerKm === 9000)).toHaveLength(1);

    const wrong = await t.call(mcp, "create_fuel_record", {
      vehicleId: car.id,
      record: fill(9100, { totalAmount: "9999" }),
    });
    expect(wrong.success).toBe(false);

    // A change based on an older copy is refused.
    const stale = await t.call(mcp, "update_fuel_record", {
      vehicleId: car.id,
      id,
      changes: { notes: "late" },
      expectedUpdatedAt: "2020-01-01T00:00:00.000Z",
    });
    expect(stale.success).toBe(false);

    const route = await t.call(mcp, "create_trip", {
      trip: {
        vehicleId: car.id,
        method: "ROUTE",
        categoryId: (await t.call<{ id: string }[]>(mcp, "list_trip_categories")).data[0]!.id,
        date: today,
        origin: "A",
        originLat: 28.4,
        originLng: 77,
        destination: "B",
        destinationLat: 28.6,
        destinationLng: 77.2,
      },
    });
    expect(route.error?.message).toContain("map route");
  });

  it("changes a document without touching its reminders or files", async () => {
    const file = await t.prisma.documentFile.findFirst({ where: { documentId: document } });
    expect(file).toBeNull();
    const added = await t.prisma.documentFile.create({
      data: {
        userId: owner.id,
        documentId: document,
        key: `e2e/${randomUUID()}`,
        fileName: "policy.pdf",
        contentType: "application/pdf",
        size: 10,
        confirmedAt: new Date(),
      },
    });
    const changed = await t.call(mcp, "update_document_metadata", {
      id: document,
      changes: { name: "Policy 2027" },
    });
    expect(changed.data).toMatchObject({
      name: "Policy 2027",
      number: "POL-1",
      reminderDays: [10],
      files: [{ id: added.id }],
    });
    expect(JSON.stringify(changed)).not.toContain(added.key);
  });

  it("deletes only after a person says yes, naming the record", async () => {
    const { token } = await t.tokenFor(owner);
    const add = async (km: number) =>
      (await t.call<FuelEntry>(mcp, "create_fuel_record", { vehicleId: car.id, record: fill(km) }))
        .data.id;
    const id = await add(9200);
    const args = { vehicleId: car.id, id };
    const exists = async () =>
      (await t.call(mcp, "get_fuel_record", { vehicleId: car.id, id })).success;

    // Clients that can't ask: refused.
    expect((await t.call(mcp, "delete_fuel_record", args)).error?.code).toBe(
      "CONFIRMATION_REQUIRED",
    );
    const legacy = await t.connect(token, { mode: "legacy", confirm: () => true });
    expect((await t.call(legacy, "delete_fuel_record", args)).error?.code).toBe(
      "CONFIRMATION_REQUIRED",
    );
    // Asked and not agreed.
    for (const said of [false, null]) {
      const no = await t.connect(token, { confirm: () => said });
      expect((await t.call(no, "delete_fuel_record", args)).error?.code).toBe("NOT_CONFIRMED");
    }
    expect(await exists()).toBe(true);

    const yes = await t.connect(token, { confirm: () => true });
    expect((await t.call(yes, "delete_fuel_record", args)).success).toBe(true);
    expect(t.questions.at(-1)).toContain("9200 km");
    expect(await exists()).toBe(false);
    expect((await t.call(yes, "delete_fuel_record", args)).error?.code).toBe("NOT_FOUND");
  });

  it("adds, archives and deletes vehicles, the last only for the owner who says yes", async () => {
    const id = randomUUID();
    const vehicle = {
      id,
      make: "Tata",
      model: "Nexon",
      manufacturingYear: 2024,
      category: "SUV",
      registrationNumber: "MH12DE1433",
      fuelType: "PETROL",
      transmission: "MANUAL",
      ownershipType: "OWNED",
      odometerKm: 100,
    };
    for (let i = 0; i < 2; i++) {
      expect((await t.call<Vehicle>(mcp, "create_vehicle", { vehicle })).data.id).toBe(id);
    }
    const inUse = async () =>
      (await t.call<Vehicle[]>(mcp, "list_vehicles")).data.some((row) => row.id === id);
    await t.call(mcp, "archive_vehicle", { vehicleId: id });
    expect(await inUse()).toBe(false);
    await t.call(mcp, "restore_vehicle", { vehicleId: id });
    expect(await inUse()).toBe(true);

    const asked = t.questions.length;
    const { person: coOwner } = await member(id, "CO_OWNER");
    const theirs = await t.connect((await t.tokenFor(coOwner)).token, { confirm: () => true });
    expect((await t.call(theirs, "delete_vehicle", { vehicleId: id })).error?.code).toBe(
      "FORBIDDEN",
    );
    expect(t.questions).toHaveLength(asked);
    expect((await t.call(mcp, "delete_vehicle", { vehicleId: id })).error?.code).toBe(
      "CONFIRMATION_REQUIRED",
    );
    const yes = await t.connect((await t.tokenFor(owner)).token, { confirm: () => true });
    expect((await t.call(yes, "delete_vehicle", { vehicleId: id })).success).toBe(true);
    expect(t.questions.at(-1)).toMatch(/Tata Nexon \(MH12DE1433\).*1 other/);
    expect(await t.prisma.vehicle.count({ where: { id } })).toBe(0);
  });

  it("manages members only after a yes, below the caller's own role", async () => {
    const shared = await t.addVehicle(owner, "Brezza");
    const { person: admin } = await member(shared.id, "ADMIN");
    const { person: driver } = await member(shared.id, "DRIVER");
    const no = await t.connect((await t.tokenFor(owner)).token, { confirm: () => false });
    const yes = await t.connect((await t.tokenFor(owner)).token, { confirm: () => true });
    const asAdmin = await t.connect((await t.tokenFor(admin)).token, { confirm: () => true });
    const invite = (role: string) => ({
      vehicleId: shared.id,
      invitation: { email: "new.driver@mcp-tools.e2e.automate.test", role },
    });
    const role = { vehicleId: shared.id, userId: driver.id, role: "VIEWER" };
    const gone = { vehicleId: shared.id, userId: driver.id };

    for (const [tool, args] of [
      ["invite_vehicle_member", invite("DRIVER")],
      ["update_vehicle_member_role", role],
      ["remove_vehicle_member", gone],
    ] as const) {
      expect((await t.call(mcp, tool, args)).error?.code, tool).toBe("CONFIRMATION_REQUIRED");
      expect((await t.call(no, tool, args)).error?.code, tool).toBe("NOT_CONFIRMED");
    }
    expect(await t.prisma.vehicleInvitation.count({ where: { vehicleId: shared.id } })).toBe(0);
    expect((await t.call(asAdmin, "invite_vehicle_member", invite("CO_OWNER"))).error?.code).toBe(
      "FORBIDDEN",
    );

    const sent = await t.call<{ id: string }>(yes, "invite_vehicle_member", invite("DRIVER"));
    expect(t.questions.at(-1)).toContain("Invite new.driver@mcp-tools.e2e.automate.test to Maruti");
    expect(sent.data).toMatchObject({ sentTo: invite("DRIVER").invitation.email, role: "DRIVER" });
    // The link is a secret for the invited person, who gets it by email.
    expect(sent.data).not.toHaveProperty("link");
    expect(
      (await t.call<unknown[]>(mcp, "list_vehicle_invitations", { vehicleId: shared.id })).data,
    ).toHaveLength(1);
    const withdrawn = await t.call(mcp, "cancel_vehicle_invitation", { id: sent.data.id });
    expect(withdrawn.data).toMatchObject({ status: "REVOKED" });

    const roleNow = async () =>
      (await t.prisma.vehicleMember.findFirst({ where: { userId: driver.id } }))?.role;
    expect((await t.call(yes, "update_vehicle_member_role", role)).success).toBe(true);
    expect(await roleNow()).toBe("VIEWER");
    expect((await t.call(asAdmin, "remove_vehicle_member", gone)).success).toBe(true);
    expect(await roleNow()).toBeUndefined();
    const stranger = await t.connect((await t.tokenFor(await t.person("Mallory"))).token, {
      confirm: () => true,
    });
    expect((await t.call(stranger, "invite_vehicle_member", invite("VIEWER"))).error?.code).toBe(
      "NOT_FOUND",
    );
  });

  it("offers a vehicle to a new owner after a yes, and moves nothing until they accept", async () => {
    const sold = await t.addVehicle(owner, "Ciaz");
    const buyer = await t.person("Priya Nair");
    const { person: coOwner } = await member(sold.id, "CO_OWNER");
    const transfer = { vehicleId: sold.id, email: buyer.email, keepAccessAs: "VIEWER" };
    const theirs = await t.connect((await t.tokenFor(coOwner)).token, { confirm: () => true });
    expect((await t.call(theirs, "offer_ownership_transfer", { transfer })).error?.code).toBe(
      "FORBIDDEN",
    );
    expect((await t.call(mcp, "offer_ownership_transfer", { transfer })).error?.code).toBe(
      "CONFIRMATION_REQUIRED",
    );
    expect(await t.prisma.vehicleTransfer.count({ where: { vehicleId: sold.id } })).toBe(0);

    const yes = await t.connect((await t.tokenFor(owner)).token, { confirm: () => true });
    const offer = await t.call<{ id: string; code: string }>(yes, "offer_ownership_transfer", {
      transfer,
    });
    expect(t.questions.at(-1)).toMatch(/Offer Maruti Suzuki Ciaz .* stay on as Viewer/);
    const ownerNow = async () =>
      (await t.prisma.vehicle.findUniqueOrThrow({ where: { id: sold.id } })).userId;
    expect(await ownerNow()).toBe(owner.id);
    // Withdrawn: the code no longer works.
    const cancelled = await t.call(mcp, "cancel_ownership_transfer", { id: offer.data.id });
    expect(cancelled.data).toMatchObject({ status: "CANCELLED", offeredTo: buyer.email });
    const accept = (id: string, code: string) =>
      t.as(buyer).post(`/vehicle-transfers/${id}/accept`, { code });
    await accept(offer.data.id, offer.data.code).expect(409);

    const again = await t.call<{ id: string; code: string }>(yes, "offer_ownership_transfer", {
      transfer,
    });
    await accept(again.data.id, again.data.code).expect(200);
    expect(await ownerNow()).toBe(buyer.id);
    // Later answers never repeat the code.
    const list = await t.call(mcp, "list_ownership_transfers");
    expect(JSON.stringify(list)).not.toContain(again.data.code);
  });

  it("opens and deletes a document's file only with the right permission and a yes", async () => {
    const { data: paper } = await t.call<{ id: string }>(mcp, "create_document_metadata", {
      document: { vehicleId: car.id, type: "PUC", name: "PUC 2026" },
    });
    const file = await t.prisma.documentFile.create({
      data: {
        userId: owner.id,
        documentId: paper.id,
        key: `e2e/${randomUUID()}`,
        fileName: "puc.pdf",
        contentType: "application/pdf",
        size: 10,
        confirmedAt: new Date(),
      },
    });
    const args = { id: paper.id, fileId: file.id };
    const opened = await t.call<{ link: string; expiresAt: string }>(
      mcp,
      "open_document_file",
      args,
    );
    expect(opened.data.link, JSON.stringify(opened)).toMatch(/^https?:/);
    expect(new Date(opened.data.expiresAt).getTime()).toBeLessThan(Date.now() + 6 * 60_000);
    // Another document's id doesn't open it, nor does a role without documents.
    expect((await t.call(mcp, "open_document_file", { ...args, id: document })).error?.code).toBe(
      "NOT_FOUND",
    );
    const { client: viewer } = await member(car.id, "VIEWER");
    expect((await t.call(viewer, "open_document_file", args)).error?.code).toBe("FORBIDDEN");
    // Reading documents doesn't include their files.
    const reader = await t.connect(
      (await t.tokenFor(owner, ["automate.documents.read", "automate.documents.write"])).token,
    );
    expect((await reader.listTools()).tools.map((tool) => tool.name)).not.toContain(
      "open_document_file",
    );

    expect((await t.call(mcp, "delete_document", { id: paper.id })).error?.code).toBe(
      "CONFIRMATION_REQUIRED",
    );
    const yes = await t.connect((await t.tokenFor(owner)).token, { confirm: () => true });
    expect((await t.call(yes, "delete_document", { id: paper.id })).success).toBe(true);
    expect(t.questions.at(-1)).toContain('"PUC 2026" and its files (puc.pdf)');
    expect(await t.prisma.documentFile.count({ where: { id: file.id } })).toBe(0);
  });

  it("refuses a yes that wasn't asked for, or was given for another record", async () => {
    const { token } = await t.tokenFor(owner);
    const { token: otherToken } = await t.tokenFor(owner);
    const add = async (km: number) =>
      (await t.call<FuelEntry>(mcp, "create_fuel_record", { vehicleId: car.id, record: fill(km) }))
        .data.id;
    // One after the other: at the same time of day, the lower reading is refused after the higher.
    const first = await add(9300);
    const second = await add(9310);
    const send = (as: string, id: string, more: object = {}) =>
      t.rpc(
        as,
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "delete_fuel_record",
            arguments: { vehicleId: car.id, id },
            _meta: {
              "io.modelcontextprotocol/protocolVersion": "2026-07-28",
              "io.modelcontextprotocol/clientInfo": { name: "raw", version: "1" },
              "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
            },
            ...more,
          },
        },
        {
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "tools/call",
          "Mcp-Name": "delete_fuel_record",
        },
      );
    const yes = { confirm: { action: "accept", content: { confirm: true } } };
    // A yes from nowhere is answered with the question.
    const asked = await send(token, first, { inputResponses: yes });
    const state = /"requestState":"([^"]+)"/.exec(asked.text)?.[1];
    expect(state, asked.text).toBeTruthy();
    // The first record's question can't delete the second, nor serve another connection.
    await send(token, second, { inputResponses: yes, requestState: state });
    await send(otherToken, first, { inputResponses: yes, requestState: state });
    await send(token, first, { inputResponses: yes, requestState: `${state!.slice(0, -4)}AAAA` });
    expect(await t.prisma.fuelEntry.count({ where: { id: { in: [first, second] } } })).toBe(2);
    await send(token, first, { inputResponses: yes, requestState: state });
    expect(await t.prisma.fuelEntry.count({ where: { id: { in: [first, second] } } })).toBe(1);
  });

  it("serves AutoMate's own assistant in process, under the same rules", async () => {
    const service = app.get(McpClientService);
    const scopes: McpScope[] = ["automate.vehicles.read", "automate.fuel.read"];
    const client = await service.connect(owner.id, scopes);
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("list_fuel_records");
    expect(names).not.toContain("create_fuel_record");
    expect((await t.call(client, "get_fuel_analytics", { vehicleId: car.id })).success).toBe(true);
    const stranger = await service.connect((await t.person("Mallory")).id, scopes);
    expect((await t.call(stranger, "get_fuel_analytics", { vehicleId: car.id })).error?.code).toBe(
      "NOT_FOUND",
    );
    await Promise.all([client.close(), stranger.close()]);
  });
});
