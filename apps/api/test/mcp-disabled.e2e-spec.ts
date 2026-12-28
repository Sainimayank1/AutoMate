/** With MCP_ENABLED off (the default) nothing of it answers, and the rest of the app is untouched. */
import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { mcpHelpers, startApp, V1 } from "./support/mcp";

vi.hoisted(() => Object.assign(process.env, { MCP_ENABLED: "false" }));

let app: NestExpressApplication;
let t: ReturnType<typeof mcpHelpers>;
beforeAll(async () => {
  app = await startApp();
  t = mcpHelpers(app, "mcp-disabled.e2e.automate.test");
}, 30_000);
afterAll(() => t.cleanUp());

it("isn't there when it's off, but connections can still be removed", async () => {
  await t.rpc("anything", { jsonrpc: "2.0", id: 1, method: "tools/list" }).expect(404);
  await t.http().post(`${V1}/oauth/register`).send({}).expect(404);
  await t.http().post(`${V1}/oauth/token`).type("form").send({}).expect(404);
  await t.http().get("/.well-known/oauth-authorization-server").expect(404);
  const health = await t.http().get(`${V1}/health/mcp`).expect(200);
  expect(t.dataOf(health)).toEqual({ status: "disabled" });

  const arjun = await t.person();
  const { id } = await t.credential(arjun);
  const config = await t.as(arjun).get("/connected-apps/config").expect(200);
  expect(t.dataOf(config)).toMatchObject({ enabled: false });
  await t.as(arjun).delete(`/connected-apps/${id}`).expect(204);
  await t.as(arjun).get("/vehicles").expect(200);
});
