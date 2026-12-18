/**
 * The assistant (M9) through the real HTTP pipeline and database, with the RAG service faked:
 * ownership, the manual match, the answer and every refusal. Manuals are shared reference data, so
 * the test uses a make of its own and removes its rows afterwards.
 */
import { randomUUID } from "node:crypto";

import type {
  ApiErrorResponse,
  ApiSuccessResponse,
  AssistantAnswer,
  AssistantStatus,
  Vehicle,
} from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { RagClient } from "@/modules/assistant/rag.client";

import { signUp as registerAndVerify } from "./support/accounts";

const DOMAIN = "assistant.e2e.automate.test";
const MAKE = `E2E Motors ${randomUUID().slice(0, 8)}`;
const DOCUMENT_ID = randomUUID();

/** Stands in for the RAG service: records what it was asked. */
const rag = {
  configured: true,
  asked: [] as { documentId: string; question: string }[],
  ask(documentId: string, question: string) {
    this.asked.push({ documentId, question });
    return Promise.resolve({
      answer: "The fuel tank holds 45 L [1].",
      answered: true,
      sources: [{ citation: 1, page: 636, section: "Specifications", excerpt: "Fuel tank 45 L" }],
    });
  },
};

describe("Assistant (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let arjun: string;
  let priya: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RagClient)
      .useValue(rag)
      .compile();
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
            email: `assistant-${randomUUID()}@${DOMAIN}`,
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
    await prisma?.vehicleManual.deleteMany({
      where: { make: { equals: MAKE, mode: "insensitive" } },
    });
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  const as = (token: string) => ({
    get: (url: string) => request(app.getHttpServer()).get(url).auth(token, { type: "bearer" }),
    post: (url: string, body?: object) =>
      request(app.getHttpServer()).post(url).auth(token, { type: "bearer" }).send(body),
  });
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;
  const errorOf = (res: request.Response) => (res.body as ApiErrorResponse).error;

  async function vehicle(token: string, model: string) {
    const plate = `KA${Math.floor(10 + Math.random() * 89)}AS${Math.floor(1000 + Math.random() * 9000)}`;
    const res = await as(token)
      .post("/api/v1/vehicles", {
        make: MAKE,
        model,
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

  const assistant = (vehicleId: string) => `/api/v1/vehicles/${vehicleId}/assistant`;

  it("says when a vehicle has no manual, and refuses questions about it", async () => {
    const car = await vehicle(arjun, "Roadster");
    const status = await as(arjun).get(assistant(car.id)).expect(200);
    expect(dataOf<AssistantStatus>(status)).toEqual({ configured: true, manual: null });

    const res = await as(arjun)
      .post(`${assistant(car.id)}/questions`, { question: "How big is the fuel tank?" })
      .expect(409);
    expect(errorOf(res).code).toBe("CONFLICT");
    expect((res.body as ApiErrorResponse).message).toBe(
      "There's no owner's manual for this car yet.",
    );
  });

  it("answers from the vehicle's manual only", async () => {
    const manual = await prisma.vehicleManual.create({
      data: {
        make: MAKE.toUpperCase(), // matched ignoring case
        model: "victoris",
        yearFrom: 2025,
        title: "Victoris owner's manual",
        externalId: `e2e-${randomUUID()}`,
        documentId: DOCUMENT_ID,
      },
    });
    const car = await vehicle(arjun, "Victoris ZXi+");

    const status = dataOf<AssistantStatus>(await as(arjun).get(assistant(car.id)).expect(200));
    expect(status.manual).toMatchObject({ id: manual.id, title: "Victoris owner's manual" });

    const res = await as(arjun)
      .post(`${assistant(car.id)}/questions`, { question: "  How big is the fuel tank?  " })
      .expect(200);
    expect(dataOf<AssistantAnswer>(res)).toMatchObject({
      answer: "The fuel tank holds 45 L [1].",
      answered: true,
      sources: [{ citation: 1, page: 636 }],
      manual: { id: manual.id },
    });
    expect(rag.asked.at(-1)).toEqual({
      documentId: DOCUMENT_ID,
      question: "How big is the fuel tank?",
    });
  });

  it("keeps other accounts' vehicles out", async () => {
    const car = await vehicle(arjun, "Victoris");
    await as(priya).get(assistant(car.id)).expect(404);
    const asked = rag.asked.length;
    await as(priya)
      .post(`${assistant(car.id)}/questions`, { question: "How big is the fuel tank?" })
      .expect(404);
    expect(rag.asked).toHaveLength(asked);
  });

  it("validates the question", async () => {
    const car = await vehicle(arjun, "Victoris");
    await as(arjun)
      .post(`${assistant(car.id)}/questions`, { question: " ?" })
      .expect(400);
    await as(arjun)
      .post(`${assistant(car.id)}/questions`, { question: "x".repeat(501) })
      .expect(400);
  });

  it("answers 503 when the server has no assistant", async () => {
    const car = await vehicle(arjun, "Victoris");
    rag.configured = false;
    try {
      const status = dataOf<AssistantStatus>(await as(arjun).get(assistant(car.id)).expect(200));
      expect(status.configured).toBe(false);
      await as(arjun)
        .post(`${assistant(car.id)}/questions`, { question: "How big is the fuel tank?" })
        .expect(503);
    } finally {
      rag.configured = true;
    }
  });
});
