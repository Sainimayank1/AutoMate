import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dropRegistry,
  forgetAccounts,
  OFFLINE_GRACE_MS,
  offlineAccount,
  rememberAccount,
} from "@/lib/offline/accounts";
import { testUser } from "@/test/mock-api";

const other = { ...testUser, id: "0190d4a2-0000-7000-8000-000000000002", email: "b@example.in" };

afterEach(() => forgetAccounts());

describe("offline account registry", () => {
  it("keeps a 'Keep me signed in' account, without its expiring photo link", async () => {
    await rememberAccount({
      user: { ...testUser, avatarUrl: "https://x/p.jpg" },
      persistent: true,
    });
    expect(await offlineAccount()).toMatchObject({
      userId: testUser.id,
      profile: { ...testUser, avatarUrl: null },
    });
  });

  it("keeps nothing for a session that ends with the browser", async () => {
    await rememberAccount({ user: testUser, persistent: true });
    await rememberAccount({ user: testUser, persistent: false });
    expect(await offlineAccount()).toBeNull();
  });

  it("forgets the previous account when another one signs in", async () => {
    await rememberAccount({ user: testUser, persistent: true });
    await rememberAccount({ user: other, persistent: true });
    expect((await offlineAccount())?.userId).toBe(other.id);
    await rememberAccount({ user: testUser, persistent: false });
    expect(await offlineAccount()).toBeNull();
  });

  it("stops offline use once the refresh cookie would have expired", async () => {
    await rememberAccount({ user: testUser, persistent: true });
    expect(await offlineAccount(Date.now() + OFFLINE_GRACE_MS - 60_000)).not.toBeNull();
    expect(await offlineAccount(Date.now() + OFFLINE_GRACE_MS + 1)).toBeNull();
  });

  it("forgets every account when the session ends", async () => {
    await rememberAccount({ user: testUser, persistent: true });
    await forgetAccounts();
    expect(await offlineAccount()).toBeNull();
  });

  it("deletes the whole registry when a build turns offline support off, even while it's open", async () => {
    await rememberAccount({ user: testUser, persistent: true });
    dropRegistry();
    await vi.waitFor(async () =>
      expect((await indexedDB.databases()).map((db) => db.name)).not.toContain("automate-offline"),
    );
    expect(await offlineAccount()).toBeNull();
  });
});
