/**
 * Getting into the MCP server (docs/mcp/authentication.md) through the real pipeline and database:
 * the whole OAuth flow with the official SDK client, tokens, scopes, revocation and the endpoint's
 * own checks.
 */
import { createHash, randomBytes } from "node:crypto";

import {
  type AuthorizationPreview,
  type ConnectedApp,
  MCP_SCOPE_NAMES,
  type McpScope,
  type ServiceCredential,
} from "@automate/shared";
import {
  Client,
  type OAuthClientProvider,
  type OAuthTokens,
  type StoredOAuthClientInformation,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AuthService } from "@/modules/auth/auth.service";

import { lastEmail } from "./support/accounts";
import { ISSUER, MCP_URL, mcpHelpers, type Person, startApp, V1 } from "./support/mcp";

vi.hoisted(() =>
  Object.assign(process.env, { MCP_ENABLED: "true", APP_API_URL: "http://localhost:3999" }),
);

const REDIRECT = "http://localhost:7777/callback";
const PING = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };

describe("MCP sign-in (e2e)", () => {
  let app: NestExpressApplication;
  let t: ReturnType<typeof mcpHelpers>;
  let arjun: Person;

  beforeAll(async () => {
    app = await startApp();
    t = mcpHelpers(app, "mcp-auth.e2e.automate.test");
    arjun = await t.person();
  }, 30_000);
  afterAll(async () => {
    await t.prisma.mcpClient.deleteMany({ where: { name: { startsWith: "E2E " } } });
    await t.cleanUp();
  });

  const register = async (redirectUris = [REDIRECT], name = "E2E app") => {
    const res = await t
      .http()
      .post(`${V1}/oauth/register`)
      .send({ redirect_uris: redirectUris, client_name: name });
    return { status: res.status, body: res.body as { client_id: string; error?: string } };
  };
  const pkce = () => {
    const verifier = randomBytes(32).toString("base64url");
    return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
  };
  const requestFor = (clientId: string, challenge: string, more: object = {}) => ({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: "automate.vehicles.read automate.fuel.read",
    ...more,
  });
  /** Straight to a code, as the consent page gets it. */
  const agree = async (
    user: Person,
    scopes: McpScope[] = ["automate.vehicles.read", "automate.fuel.read"],
  ) => {
    const { body } = await register();
    const { verifier, challenge } = pkce();
    const res = await t
      .as(user)
      .post("/connected-apps/authorizations", {
        request: requestFor(body.client_id, challenge),
        scopes,
      })
      .expect(200);
    const url = new URL(t.dataOf<{ redirectUrl: string }>(res).redirectUrl);
    return { clientId: body.client_id, verifier, code: url.searchParams.get("code")! };
  };
  const token = (form: Record<string, string>) =>
    t.http().post(`${V1}/oauth/token`).type("form").send(form);
  const exchange = (grant: { clientId: string; verifier: string; code: string }, more = {}) =>
    token({
      grant_type: "authorization_code",
      client_id: grant.clientId,
      code: grant.code,
      code_verifier: grant.verifier,
      redirect_uri: REDIRECT,
      ...more,
    });

  it("connects the official client: discovery, registration, consent, PKCE, refresh and revoking", async () => {
    let client: StoredOAuthClientInformation | undefined;
    let tokens: OAuthTokens | undefined;
    let verifier = "";
    let consent: URL | undefined;
    const provider: OAuthClientProvider = {
      redirectUrl: REDIRECT,
      clientMetadata: {
        client_name: "E2E Claude",
        redirect_uris: [REDIRECT],
        scope: "automate.vehicles.read automate.fuel.read",
      },
      state: () => "state-1",
      clientInformation: () => client,
      saveClientInformation: (info) => void (client = info),
      tokens: () => tokens,
      saveTokens: (saved) => void (tokens = saved),
      redirectToAuthorization: (url) => void (consent = url),
      saveCodeVerifier: (value) => void (verifier = value),
      codeVerifier: () => verifier,
    };
    const transport = () =>
      new StreamableHTTPClientTransport(new URL(MCP_URL), {
        fetch: t.localFetch,
        authProvider: provider,
      });
    const connect = async (via = transport()) => {
      const mcp = new Client(
        { name: "e2e", version: "1" },
        { versionNegotiation: { mode: "auto" } },
      );
      await mcp.connect(via);
      return mcp;
    };

    const first = transport();
    await expect(connect(first)).rejects.toThrow(UnauthorizedError);
    expect(consent!.pathname).toBe("/connect-app");

    // The consent page: what's asked, then the person's yes to less than that.
    const asked = Object.fromEntries(consent!.searchParams);
    const preview = t.dataOf<AuthorizationPreview>(
      await t.as(arjun).post("/connected-apps/authorizations/preview", asked).expect(200),
    );
    expect(preview).toMatchObject({
      appName: "E2E Claude",
      redirectHost: "localhost:7777",
      // The client asks for all the server has, whatever its own metadata says.
      scopes: MCP_SCOPE_NAMES,
    });
    expect(new URL(preview.cancelUrl).searchParams.get("error")).toBe("access_denied");
    const { redirectUrl } = t.dataOf<{ redirectUrl: string }>(
      await t
        .as(arjun)
        .post("/connected-apps/authorizations", {
          request: asked,
          scopes: ["automate.vehicles.read"],
        })
        .expect(200),
    );
    const back = new URL(redirectUrl);
    expect(back.searchParams.get("state")).toBe("state-1");
    expect(back.searchParams.get("iss")).toBe(ISSUER);

    await first.finishAuth(back.searchParams);
    const mcp = await connect();
    const names = (await mcp.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("list_vehicles");
    expect(names).not.toContain("list_fuel_records");
    await mcp.close();

    // An expired access token is refreshed by the client itself, with a new refresh token.
    const before = tokens!;
    tokens = { ...before, access_token: "expired" };
    await (await connect()).close();
    expect(tokens.refresh_token).not.toBe(before.refresh_token);

    // The person sees it, with when it was used, and removes it: the token is dead at once.
    const list = t.dataOf<ConnectedApp[]>(await t.as(arjun).get("/connected-apps").expect(200));
    const mine = list.find((row) => row.name === "E2E Claude")!;
    expect(mine).toMatchObject({ kind: "APP", scopes: ["automate.vehicles.read"] });
    expect(mine.lastUsedAt).not.toBeNull();
    await t
      .as(await t.person())
      .delete(`/connected-apps/${mine.id}`)
      .expect(404);
    await t.rpc(tokens.access_token, PING).expect(200);
    await t.as(arjun).delete(`/connected-apps/${mine.id}`).expect(204);
    await t.rpc(tokens.access_token, PING).expect(401);
  });

  it("refuses redirect addresses an app didn't register, and unsafe ones", async () => {
    for (const uri of [
      "javascript:alert(1)",
      "http://evil.test/cb",
      "https://ok.test/#x",
      "https://u:p@ok.test/",
      "data:text/html,x",
    ]) {
      expect((await register([uri])).body.error).toBe("invalid_redirect_uri");
    }
    const { body } = await register();
    const { challenge } = pkce();
    const preview = (more: object) =>
      t
        .as(arjun)
        .post(
          "/connected-apps/authorizations/preview",
          requestFor(body.client_id, challenge, more),
        );
    // A desktop app's port may differ; nothing else may.
    await preview({ redirect_uri: "http://localhost:9999/callback" }).expect(200);
    await preview({ redirect_uri: "http://localhost:7777/other" }).expect(400);
    await preview({ redirect_uri: "https://evil.test/callback" }).expect(400);
    await preview({ resource: "https://evil.test/mcp" }).expect(400);
    await preview({ code_challenge_method: "plain" }).expect(400);
    // Agreeing to more than the app asked for isn't possible either.
    await t
      .as(arjun)
      .post("/connected-apps/authorizations", {
        request: requestFor(body.client_id, challenge),
        scopes: ["automate.expenses.write"],
      })
      .expect(400);
  });

  it("takes a code once, from the app it was for, with its verifier", async () => {
    const grant = await agree(arjun);
    const other = (await register()).body.client_id;
    await exchange(grant, { code_verifier: pkce().verifier }).expect(400);
    await exchange(grant, { client_id: other }).expect(400);
    await exchange(grant, { redirect_uri: "http://localhost:1/callback" }).expect(400);
    await exchange(grant, { resource: "https://evil.test" }).expect(400);

    const first = (await exchange(grant).expect(200)).body as OAuthTokens;
    await t.rpc(first.access_token, PING).expect(200);
    // Used again: someone copied it, so what it gave out ends.
    const again = await exchange(grant).expect(400);
    expect((again.body as { error: string }).error).toBe("invalid_grant");
    await t.rpc(first.access_token, PING).expect(401);

    // Two exchanges at once: one connection.
    const race = await agree(arjun);
    const results = await Promise.all([exchange(race), exchange(race)]);
    expect(results.filter((res) => res.status === 200).length).toBeLessThanOrEqual(1);
    expect(
      await t.prisma.mcpConnection.count({ where: { clientId: race.clientId } }),
    ).toBeLessThanOrEqual(1);

    const late = await agree(arjun);
    await t.prisma.mcpAuthCode.updateMany({
      where: { clientId: late.clientId },
      data: { expiresAt: new Date(0) },
    });
    await exchange(late).expect(400);
  });

  it("rotates refresh tokens and ends the connection when an old one comes back", async () => {
    const grant = await agree(arjun);
    const one = (await exchange(grant).expect(200)).body as OAuthTokens;
    const refresh = (value: string, more = {}) =>
      token({
        grant_type: "refresh_token",
        client_id: grant.clientId,
        refresh_token: value,
        ...more,
      });
    await refresh(one.refresh_token!, { scope: "automate.expenses.write" }).expect(400);
    const two = (await refresh(one.refresh_token!).expect(200)).body as OAuthTokens;
    await t.rpc(two.access_token, PING).expect(200);
    await refresh(one.refresh_token!).expect(400);
    await refresh(two.refresh_token!).expect(400);
    await t.rpc(two.access_token, PING).expect(401);

    // An app that signs out ends its own connection.
    const next = await agree(arjun);
    const held = (await exchange(next).expect(200)).body as OAuthTokens;
    await t
      .http()
      .post(`${V1}/oauth/revoke`)
      .type("form")
      .send({ token: held.refresh_token! })
      .expect(200);
    await t.rpc(held.access_token, PING).expect(401);
  });

  it("gives a service credential its scopes until it expires or is removed", async () => {
    const made = t.dataOf<ServiceCredential>(
      await t
        .as(arjun)
        .post("/connected-apps/credentials", {
          name: "Home server",
          scopes: ["automate.vehicles.read", "automate.fuel.read"],
          expiresInDays: 30,
        })
        .expect(201),
    );
    await t
      .as(arjun)
      .post("/connected-apps/credentials", {
        name: "Forever",
        scopes: ["automate.vehicles.read"],
        expiresInDays: 9999,
      })
      .expect(400);
    const grant = (more: Record<string, string> = {}) =>
      token({
        grant_type: "client_credentials",
        client_id: made.id,
        client_secret: made.clientSecret,
        ...more,
      });
    const narrow = (await grant({ scope: "automate.vehicles.read" }).expect(200))
      .body as OAuthTokens;
    expect(narrow).toMatchObject({ scope: "automate.vehicles.read" });
    expect(narrow.refresh_token).toBeUndefined();
    await t
      .http()
      .post(`${V1}/oauth/token`)
      .auth(made.id, made.clientSecret)
      .type("form")
      .send({ grant_type: "client_credentials" })
      .expect(200);
    await grant({ scope: "automate.expenses.read" }).expect(400);
    // SDK clients ask for everything there is: they get what the credential has, no more.
    const all = await grant({ scope: MCP_SCOPE_NAMES.join(" ") }).expect(200);
    expect(all.body).toMatchObject({ scope: "automate.vehicles.read automate.fuel.read" });
    await grant({ client_secret: "wrong" }).expect(401);
    // The list never shows the secret again.
    const list = await t.as(arjun).get("/connected-apps").expect(200);
    expect(JSON.stringify(list.body)).not.toContain(made.clientSecret);

    await t.prisma.mcpConnection.update({
      where: { id: made.id },
      data: { expiresAt: new Date(0) },
    });
    await grant().expect(401);
    await t.rpc(narrow.access_token, PING).expect(401);
  });

  it("keeps the web's tokens and MCP's apart, and says where to sign in", async () => {
    const { token: mcp } = await t.tokenFor(arjun);
    await t.http().get(`${V1}/vehicles`).auth(mcp, { type: "bearer" }).expect(401);
    await t.http().get(`${V1}/connected-apps`).auth(mcp, { type: "bearer" }).expect(401);

    for (const bad of [null, arjun.token, "nonsense", `${mcp.slice(0, -3)}abc`]) {
      const res = await t.rpc(bad, PING).expect(401);
      expect(res.headers["www-authenticate"]).toContain(
        `resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/api/v1/mcp"`,
      );
    }
    const metadata = await t
      .http()
      .get("/.well-known/oauth-protected-resource/api/v1/mcp")
      .expect(200);
    expect(metadata.body).toMatchObject({ resource: MCP_URL, authorization_servers: [ISSUER] });
  });

  it("answers a call without its scope with what to ask for", async () => {
    const { token: narrow } = await t.tokenFor(arjun, ["automate.vehicles.read"]);
    const res = await t
      .rpc(narrow, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_vehicle_expenses", arguments: {} },
      })
      .expect(403);
    expect(res.headers["www-authenticate"]).toContain('error="insufficient_scope"');
    expect(res.headers["www-authenticate"]).toContain("automate.expenses.read");
  });

  it("refuses other hosts and other websites", async () => {
    const { token: mcp } = await t.tokenFor(arjun);
    await t.rpc(mcp, PING, { Host: "evil.test" }).expect(403);
    await t.rpc(mcp, PING, { Origin: "https://evil.test" }).expect(403);
    await t.rpc(mcp, PING, { Origin: ISSUER }).expect(200);
  });

  it("limits each connection on its own", async () => {
    const [busy, calm] = await Promise.all([t.tokenFor(arjun), t.tokenFor(arjun)]);
    const statuses: number[] = [];
    for (let batch = 0; batch < 7; batch++) {
      const answers = await Promise.all(Array.from({ length: 20 }, () => t.rpc(busy.token, PING)));
      statuses.push(...answers.map((res) => res.status));
    }
    expect(statuses.filter((status) => status === 200)).toHaveLength(120);
    expect(statuses.filter((status) => status === 429)).toHaveLength(20);
    await t.rpc(calm.token, PING).expect(200);
  }, 30_000);

  it("ends every connection when the password is reset", async () => {
    const priya = await t.person("Priya Nair");
    const { token: mcp } = await t.tokenFor(priya);
    await t.rpc(mcp, PING).expect(200);
    const auth = app.get(AuthService);
    await auth.forgotPassword({ email: priya.email });
    // Sent without waiting for it.
    const link = await vi.waitFor(async () => {
      const found = /#token=([\w-]+)/.exec((await lastEmail(priya.email)).text)?.[1];
      if (!found) throw new Error("No reset link yet");
      return found;
    });
    await auth.resetPassword({ token: link, password: "Another2026safe" });
    await t.rpc(mcp, PING).expect(401);
  });
});
