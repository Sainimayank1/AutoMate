import { createHash } from "node:crypto";

import type { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "@/config/env.validation";

import { PwnedPasswordsService } from "./pwned-passwords.service";

const PASSWORD = "correct horse battery staple";
const SHA1 = createHash("sha1").update(PASSWORD).digest("hex").toUpperCase();

const service = (enabled = true) =>
  new PwnedPasswordsService({ get: () => enabled } as unknown as ConfigService<Env, true>);
const reply = (body: string, status = 200) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, { status }));

describe("PwnedPasswordsService", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends only the first 5 hash characters and finds a breached password", async () => {
    const fetch = reply(`0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n${SHA1.slice(5)}:42\r\n`);
    expect(await service().isBreached(PASSWORD)).toBe(true);
    const url = fetch.mock.calls[0]![0] as string;
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${SHA1.slice(0, 5)}`);
    expect(url).not.toContain(SHA1.slice(5));
  });

  it("ignores padding lines and passwords not in the list", async () => {
    reply(`${SHA1.slice(5)}:0\r\n0018A45C4D1DEF81644B54AB7F969B88D65:3`);
    expect(await service().isBreached(PASSWORD)).toBe(false);
  });

  it("lets the password through when the service fails", async () => {
    reply("", 503);
    expect(await service().isBreached(PASSWORD)).toBe(false);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    expect(await service().isBreached(PASSWORD)).toBe(false);
  });

  it("makes no call when turned off", async () => {
    const fetch = reply("");
    expect(await service(false).isBreached(PASSWORD)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
