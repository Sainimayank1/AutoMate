import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";

import type { ApiSuccessResponse, McpScope, ServiceCredential, Vehicle } from "@automate/shared";
import { MCP_SCOPE_NAMES } from "@automate/shared";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { hashToken, newToken } from "@/modules/auth/tokens";

import { signUp } from "./accounts";

/** What the tokens are for. Tests listen on a free port and send these addresses there. */
export const ISSUER = "http://localhost:3999";
export const MCP_URL = `${ISSUER}/api/v1/mcp`;
export const V1 = "/api/v1";

export interface Person {
  id: string;
  email: string;
  token: string;
}
export interface Answer<T = Record<string, unknown>> {
  success: boolean;
  data: T;
  meta?: { total: number; page: number };
  error?: { code: string; message: string; details?: { field: string }[] };
}

/** The real app, listening. The spec sets MCP_ENABLED and APP_API_URL in `vi.hoisted`. */
export async function startApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    bufferLogs: true,
  });
  configureApp(app);
  await app.listen(0, "127.0.0.1");
  return app;
}

export function mcpHelpers(app: NestExpressApplication, domain: string) {
  const prisma = app.get(PrismaService);
  const http = () => request(app.getHttpServer());
  const origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;

  /** `fetch` that sends the configured public address to the port the test listens on. */
  const localFetch = (url: string | URL, init?: RequestInit) =>
    fetch(String(url).replace(ISSUER, origin), init);

  const person = async (name = "Arjun Mehta"): Promise<Person> => {
    const email = `mcp-${randomUUID()}@${domain}`;
    const { session } = await signUp(app, {
      name,
      email,
      password: "Drive2026safe",
      acceptedTerms: true,
    });
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { id, email, token: session.accessToken };
  };

  const as = ({ token }: Person) => ({
    get: (url: string) => http().get(`${V1}${url}`).auth(token, { type: "bearer" }),
    post: (url: string, body: object = {}) =>
      http().post(`${V1}${url}`).auth(token, { type: "bearer" }).send(body),
    delete: (url: string) => http().delete(`${V1}${url}`).auth(token, { type: "bearer" }),
  });

  const addVehicle = async (owner: Person, model = "Victoris") =>
    dataOf<Vehicle>(
      await as(owner)
        .post("/vehicles", {
          make: "Maruti Suzuki",
          model,
          manufacturingYear: 2025,
          category: "SUV",
          registrationNumber: `HR26AB${Math.floor(1000 + Math.random() * 9000)}`,
          fuelType: "PETROL",
          transmission: "MANUAL",
          ownershipType: "OWNED",
          odometerKm: 8000,
        })
        .expect(201),
    );

  /** Straight into the table: making credentials over HTTP is rate limited, and tested once. */
  const credential = async (user: Person, scopes: readonly McpScope[] = MCP_SCOPE_NAMES) => {
    const secret = newToken();
    const { id } = await prisma.mcpConnection.create({
      data: {
        userId: user.id,
        name: "Test",
        scopes: [...scopes],
        secretHash: hashToken(secret),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    return { id, clientSecret: secret } satisfies Partial<ServiceCredential>;
  };
  const tokenFor = async (user: Person, scopes?: readonly McpScope[]) => {
    const { id, clientSecret } = await credential(user, scopes);
    const res = await http()
      .post(`${V1}/oauth/token`)
      .type("form")
      .send({ grant_type: "client_credentials", client_id: id, client_secret: clientSecret })
      .expect(200);
    return { connectionId: id, token: (res.body as { access_token: string }).access_token };
  };

  /** A connected SDK client. `confirm`: what the person answers when asked about a delete. */
  const connect = async (
    token: string,
    { mode = "auto", confirm }: { mode?: "auto" | "legacy"; confirm?: () => boolean | null } = {},
  ) => {
    const client = new Client(
      { name: "test", version: "1.0.0" },
      {
        versionNegotiation: { mode },
        ...(confirm && { capabilities: { elicitation: { form: {} } } }),
      },
    );
    if (confirm) {
      client.setRequestHandler("elicitation/create", (asked) => {
        questions.push((asked.params as { message: string }).message);
        const answer = confirm();
        return answer === null
          ? { action: "decline" }
          : { action: "accept", content: { confirm: answer } };
      });
    }
    await client.connect(
      new StreamableHTTPClientTransport(new URL(MCP_URL), {
        fetch: localFetch,
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    return client;
  };
  const questions: string[] = [];

  const call = async <T = Record<string, unknown>>(
    client: Client,
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<Answer<T>> => {
    const result = await client.callTool({ name, arguments: args });
    if (result.structuredContent) return result.structuredContent as unknown as Answer<T>;
    const text = result.content[0]?.type === "text" ? result.content[0].text : "";
    return { success: false, data: null as T, error: { code: "INVALID_INPUT", message: text } };
  };

  /** One JSON-RPC message by hand, for what an SDK client would never send. */
  const rpc = (token: string | null, body: object, headers: Record<string, string> = {}) => {
    const sent = http()
      .post(`${V1}/mcp`)
      .set({ Accept: "application/json, text/event-stream", ...headers });
    return (token ? sent.auth(token, { type: "bearer" }) : sent).send(body);
  };

  const cleanUp = async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${domain}` } } });
    await app.close();
  };

  return {
    prisma,
    http,
    dataOf,
    localFetch,
    person,
    as,
    addVehicle,
    credential,
    tokenFor,
    connect,
    questions,
    call,
    rpc,
    cleanUp,
  };
}
