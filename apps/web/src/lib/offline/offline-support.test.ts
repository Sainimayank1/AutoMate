import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { env } from "@/lib/env";
import { forgetAccounts, offlineAccount, rememberAccount } from "@/lib/offline/accounts";
import { startOfflineSupport } from "@/lib/offline/offline-support";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { mockApi, ok, testSession, testUser } from "@/test/mock-api";

beforeAll(() => {
  env.VITE_OFFLINE = "true";
  startOfflineSupport();
});

afterEach(async () => {
  useSessionStore.getState().clearSession();
  useConnectivityStore.setState({ status: "online" });
  await forgetAccounts();
});

describe("offline support's session rules", () => {
  it("keeps a 'Keep me signed in' account when the server issues its session", async () => {
    useSessionStore.getState().setSession({ user: testUser, accessToken: "t", persistent: true });
    await vi.waitFor(async () => expect((await offlineAccount())?.userId).toBe(testUser.id));
  });

  it("forgets the account when the session ends", async () => {
    await rememberAccount({ user: testUser, persistent: true });
    useSessionStore.getState().setSession({ user: testUser, accessToken: "t", persistent: true });
    useSessionStore.getState().clearSession();
    await vi.waitFor(async () => expect(await offlineAccount()).toBeNull());
  });

  it("asks the server to confirm an offline session once the API answers again", async () => {
    useSessionStore.getState().setOffline(testUser);
    useConnectivityStore.setState({ status: "unreachable" });
    const calls = mockApi(ok(testSession("back")));

    useConnectivityStore.getState().answered();
    await vi.waitFor(() =>
      expect(useSessionStore.getState()).toMatchObject({
        status: "authenticated",
        session: { accessToken: "back" },
      }),
    );
    expect(calls.map((call) => call.url)).toEqual(["/auth/refresh"]);
  });
});
