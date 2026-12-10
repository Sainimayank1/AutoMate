import { expect, test } from "@playwright/test";

import { signUp } from "./helpers";

/**
 * Opening AutoMate without a connection (docs/architecture/offline.md). Needs a production build
 * made with VITE_OFFLINE=true (the service worker precaches nothing in `pnpm dev`), so it runs
 * against a preview, as in CI.
 */
test.skip(
  process.env.VITE_OFFLINE !== "true" || !process.env.E2E_BASE_URL,
  "needs a preview of a build made with VITE_OFFLINE=true",
);

test("a 'Keep me signed in' session opens the app offline and picks up again online", async ({
  page,
  context,
}) => {
  // Verifying the email signs in with "Keep me signed in"; the cookie lands in this browser.
  await signUp(page.request, "Arjun Mehta");
  await page.goto("/garage");
  await expect(page.getByRole("heading", { level: 1, name: "Your garage" })).toBeVisible();
  // The service worker controls the page only once it has installed, so the app shell is cached.
  await page.waitForFunction("navigator.serviceWorker.controller !== null");

  await context.setOffline(true);
  await page.reload();
  // The shell comes from the cache and the session goes on offline: no trip to sign in.
  await expect(page.getByRole("heading", { level: 1, name: "Your garage" })).toBeVisible();
  await expect(page).toHaveURL(/\/garage$/);
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

  // Back online: the server confirms the session and the page loads its data.
  await context.setOffline(false);
  await expect(page.getByRole("heading", { name: "No vehicles yet" })).toBeVisible({
    timeout: 30_000,
  });
});
