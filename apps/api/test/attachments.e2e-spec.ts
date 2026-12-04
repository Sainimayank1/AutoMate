/**
 * Attachments and the storage sweep through the real HTTP pipeline, database and local storage:
 * a receipt on an expense end to end, files going with their record, abandoned uploads swept,
 * and other users kept out.
 */
import { randomUUID } from "node:crypto";
import { access, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";

import {
  addDays,
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type Attachment,
  type Expense,
  type FileLink,
  type PageMeta,
  todayIn,
  type UploadSlot,
  type Vehicle,
} from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import sharp from "sharp";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { seedSystemExpenseCategories } from "@/modules/expenses/expense-categories.seed";
import { DRAIN_AFTER_MS, StorageSweepService } from "@/storage/storage-sweep.service";

import { signUp as registerAndVerify } from "./support/accounts";

const DOMAIN = "attachments.e2e.automate.test";
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
]);
const stored = (key: string) => resolve(".storage", key);
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

describe("Attachments (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let sweep: StorageSweepService;
  const keyed = new Map<string, string>();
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
    sweep = app.get(StorageSweepService);
    await seedSystemExpenseCategories(prisma);
    for (const row of await prisma.expenseCategory.findMany({ where: { userId: null } })) {
      keyed.set(row.key!, row.id);
    }
  });

  afterAll(async () => {
    const users = await prisma?.user.findMany({
      where: { email: { endsWith: `@${DOMAIN}` } },
      select: { id: true },
    });
    for (const user of users ?? []) {
      await rm(resolve(".storage/users", user.id), { recursive: true, force: true });
    }
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  const signUp = async () =>
    (
      await registerAndVerify(
        app,
        {
          name: "Arjun Mehta",
          email: `files-${randomUUID()}@${DOMAIN}`,
          password: "Drive2026safe",
          acceptedTerms: true,
        },
        {},
      )
    ).session.accessToken;
  const as = (token: string) => ({
    get: (url: string) => request(app.getHttpServer()).get(url).auth(token, { type: "bearer" }),
    post: (url: string, body?: object) =>
      request(app.getHttpServer()).post(url).auth(token, { type: "bearer" }).send(body),
    delete: (url: string) =>
      request(app.getHttpServer()).delete(url).auth(token, { type: "bearer" }),
  });
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;

  async function vehicle(token: string) {
    const plate = `HR${Math.floor(10 + Math.random() * 89)}EV${Math.floor(1000 + Math.random() * 9000)}`;
    return dataOf<Vehicle>(
      await as(token)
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
        .expect(201),
    );
  }

  async function expense(token: string) {
    const car = await vehicle(token);
    return dataOf<Expense>(
      await as(token)
        .post("/api/v1/expenses", {
          allocation: { mode: "single", vehicleId: car.id },
          categoryId: keyed.get("DAILY_USAGE"),
          title: "Car wash",
          amount: "450",
          date: addDays(today, -1),
        })
        .expect(201),
    );
  }

  /** Announce, PUT straight to storage, confirm. */
  async function upload(
    token: string,
    ownerId: string,
    file = { bytes: PNG, contentType: "image/png", fileName: "receipt.png" },
    owner = "expense",
  ) {
    const slot = dataOf<UploadSlot>(
      await as(token)
        .post("/api/v1/attachments/uploads", {
          owner,
          ownerId,
          fileName: file.fileName,
          contentType: file.contentType,
          size: file.bytes.length,
        })
        .expect(201),
    );
    await request(app.getHttpServer())
      .put(new URL(slot.url).pathname)
      .set(slot.headers)
      .send(file.bytes)
      .expect(200);
    return {
      slot,
      confirm: () => as(token).post(`/api/v1/attachments/uploads/${slot.fileId}/confirm`),
    };
  }

  it("keeps a receipt on an expense: upload, list, link, remove", async () => {
    const token = await signUp();
    const wash = await expense(token);
    const { confirm } = await upload(token, wash.id);
    const receipt = dataOf<Attachment>(await confirm().expect(200));
    expect(receipt).toMatchObject({ fileName: "receipt.png", contentType: "image/png", size: 16 });

    const list = await as(token)
      .get(`/api/v1/attachments?owner=expense&ownerId=${wash.id}`)
      .expect(200);
    expect(dataOf<Attachment[]>(list).map((file) => file.id)).toEqual([receipt.id]);
    expect((list.body as ApiSuccessResponse<unknown, PageMeta>).meta).toMatchObject({ total: 1 });
    const link = dataOf<FileLink>(
      await as(token).get(`/api/v1/attachments/${receipt.id}/link`).expect(200),
    );
    expect(link.url).toContain("/storage/local/");

    const row = await prisma.attachment.findUniqueOrThrow({ where: { id: receipt.id } });
    expect(await exists(stored(row.key))).toBe(true);
    await as(token).delete(`/api/v1/attachments/${receipt.id}`).expect(204);
    expect(await exists(stored(row.key))).toBe(false);
    await as(token).get(`/api/v1/attachments/${receipt.id}/link`).expect(404);
  });

  it("keeps one photo on a vehicle: linked on the vehicle, replaced by the next, gone with it", async () => {
    const token = await signUp();
    const car = await vehicle(token);
    const shot = (background: string, format: "jpeg" | "png") =>
      sharp({ create: { width: 800, height: 600, channels: 3, background } })
        [format]()
        .toBuffer();
    const photo = (bytes: typeof PNG, contentType: string, fileName: string) =>
      upload(token, car.id, { bytes, contentType, fileName }, "vehicle").then(({ confirm }) =>
        confirm().expect(200),
      );

    const first = dataOf<Attachment>(
      await photo(await shot("#33669a", "jpeg"), "image/jpeg", "victoris.jpg"),
    );
    const shown = dataOf<Vehicle>(await as(token).get(`/api/v1/vehicles/${car.id}`).expect(200));
    expect(shown.photo).toMatchObject({ id: first.id });
    expect(shown.photo!.url).toContain("/storage/local/");
    expect(shown.photo!.thumbnailUrl).not.toBe(shown.photo!.url);
    const garage = dataOf<Vehicle[]>(await as(token).get("/api/v1/vehicles").expect(200));
    expect(garage.find((item) => item.id === car.id)?.photo?.id).toBe(first.id);

    // The next photo replaces it, stored file and all.
    const firstRow = await prisma.attachment.findUniqueOrThrow({ where: { id: first.id } });
    const second = dataOf<Attachment>(
      await photo(await shot("#9a3366", "png"), "image/png", "victoris.png"),
    );
    expect(await prisma.attachment.findUnique({ where: { id: first.id } })).toBeNull();
    expect(await exists(stored(firstRow.key))).toBe(false);
    expect(
      dataOf<Vehicle>(await as(token).get(`/api/v1/vehicles/${car.id}`).expect(200)).photo?.id,
    ).toBe(second.id);

    // Only a photo browsers can show, and only on your own vehicle.
    const pdf = await as(token)
      .post("/api/v1/attachments/uploads", {
        owner: "vehicle",
        ownerId: car.id,
        fileName: "rc.pdf",
        contentType: "application/pdf",
        size: 1000,
      })
      .expect(400);
    expect((pdf.body as ApiErrorResponse).error.details[0]).toMatchObject({
      field: "contentType",
    });
    await as(await signUp())
      .post("/api/v1/attachments/uploads", {
        owner: "vehicle",
        ownerId: car.id,
        fileName: "car.jpg",
        contentType: "image/jpeg",
        size: 1000,
      })
      .expect(404);

    // Deleting the vehicle deletes its photo; the sweep removes the stored file.
    const secondRow = await prisma.attachment.findUniqueOrThrow({ where: { id: second.id } });
    await as(token).delete(`/api/v1/vehicles/${car.id}`).expect(204);
    expect(await prisma.attachment.findUnique({ where: { id: second.id } })).toBeNull();
    await sweep.run(new Date(Date.now() + DRAIN_AFTER_MS + 60_000));
    expect(await exists(stored(secondRow.key))).toBe(false);
  });

  it("keeps a small WebP preview of a photo, linked with ?size=thumb and removed with it", async () => {
    const token = await signUp();
    const wash = await expense(token);
    const photo = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: "#33669a" },
    })
      .jpeg()
      .toBuffer();
    const { confirm } = await upload(token, wash.id, {
      bytes: photo,
      contentType: "image/jpeg",
      fileName: "odometer.jpg",
    });
    const file = dataOf<Attachment>(await confirm().expect(200));
    expect(file.thumbnail).toBe(true);
    const row = await prisma.attachment.findUniqueOrThrow({ where: { id: file.id } });
    const thumb = await sharp(await readFile(stored(row.thumbKey!))).metadata();
    expect(thumb).toMatchObject({ format: "webp", width: 400, height: 300 });

    const full = dataOf<FileLink>(await as(token).get(`/api/v1/attachments/${file.id}/link`));
    const small = dataOf<FileLink>(
      await as(token).get(`/api/v1/attachments/${file.id}/link?size=thumb`).expect(200),
    );
    expect(small.url).not.toBe(full.url);
    await as(token).get(`/api/v1/attachments/${file.id}/link?size=huge`).expect(400);

    await as(token).delete(`/api/v1/attachments/${file.id}`).expect(204);
    expect(await exists(stored(row.thumbKey!))).toBe(false);

    // A file sharp can't read is kept, just without a preview.
    const broken = dataOf<Attachment>(await (await upload(token, wash.id)).confirm().expect(200));
    expect(broken.thumbnail).toBe(false);
  });

  it("refuses a file that isn't what it says, and other users' records", async () => {
    const token = await signUp();
    const wash = await expense(token);
    const slot = dataOf<UploadSlot>(
      await as(token)
        .post("/api/v1/attachments/uploads", {
          owner: "expense",
          ownerId: wash.id,
          fileName: "receipt.pdf",
          contentType: "application/pdf",
          size: PNG.length,
        })
        .expect(201),
    );
    await request(app.getHttpServer())
      .put(new URL(slot.url).pathname)
      .set(slot.headers)
      .send(PNG)
      .expect(200);
    const refused = await as(token)
      .post(`/api/v1/attachments/uploads/${slot.fileId}/confirm`)
      .expect(400);
    expect((refused.body as ApiErrorResponse).error.details[0]).toMatchObject({ field: "file" });

    const other = await signUp();
    await as(other).get(`/api/v1/attachments?owner=expense&ownerId=${wash.id}`).expect(404);
    await as(other)
      .post("/api/v1/attachments/uploads", {
        owner: "expense",
        ownerId: wash.id,
        fileName: "x.png",
        contentType: "image/png",
        size: 16,
      })
      .expect(404);
  });

  it("removes files with their record, and sweeps abandoned uploads", async () => {
    const token = await signUp();
    const wash = await expense(token);
    const { slot, confirm } = await upload(token, wash.id);
    await confirm().expect(200);
    const kept = await prisma.attachment.findUniqueOrThrow({ where: { id: slot.fileId } });

    // Announced and sent, never confirmed, two days ago.
    const abandoned = await upload(token, wash.id);
    await prisma.attachment.update({
      where: { id: abandoned.slot.fileId },
      data: { createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) },
    });
    const left = await prisma.attachment.findUniqueOrThrow({
      where: { id: abandoned.slot.fileId },
    });
    // Queued keys are deleted only once every upload slot for them has expired. Checked by the
    // end state, not this sweep's counts: test files run side by side on one database, and
    // another file's background sweep may get there first.
    const later = () => new Date(Date.now() + DRAIN_AFTER_MS + 60_000);
    await sweep.run(later());
    expect(await prisma.attachment.findUnique({ where: { id: left.id } })).toBeNull();
    expect(await exists(stored(left.key))).toBe(false);
    expect(await exists(stored(kept.key))).toBe(true);

    // Deleting the expense takes its receipt with it: the trigger queues the object (the row is
    // gone, so only the queue can lead the sweep to the file).
    await as(token).delete(`/api/v1/expenses/${wash.id}`).expect(204);
    expect(await prisma.attachment.findUnique({ where: { id: kept.id } })).toBeNull();
    await sweep.run(later());
    expect(await exists(stored(kept.key))).toBe(false);
    expect(await prisma.storageOrphan.findUnique({ where: { key: kept.key } })).toBeNull();
  });
});
