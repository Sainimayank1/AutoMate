import { expect, type Page, test } from "@playwright/test";

import { addVehicle, CONTROLLED, KEPT, PREPARED, signUp, until } from "./helpers";

/**
 * Every area saves without a connection (docs/architecture/offline.md §8): each change made here
 * offline, through the pages, is kept on the device and reaches the server once, back online.
 * Needs a preview of a build made with VITE_OFFLINE=true, as offline.spec.ts.
 */
test.skip(
  process.env.VITE_OFFLINE !== "true" || !process.env.E2E_BASE_URL,
  "needs a preview of a build made with VITE_OFFLINE=true",
);

const SAVED = "Saved on this device. It will sync when you're back online.";

/** The page said the change is kept on this device; once the toast goes, the next one is new. */
async function keptHere(page: Page) {
  await expect(page.getByText(SAVED).last()).toBeVisible();
  await expect(page.getByText(SAVED)).toHaveCount(0, { timeout: 20_000 });
}

test("every area saves offline and syncs once, back online", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop", "one run covers it; the pages are the same on phones");
  test.setTimeout(300_000);

  const account = await signUp(page.request, "Arjun Mehta");
  const car = await addVehicle(account);
  const old = await addVehicle(account);
  await account.call("POST", `/vehicles/${old.id}/archive`);
  const types = await account.call<{ id: string; key: string | null }[]>(
    "GET",
    "/trip-categories?pageSize=100",
  );
  const roadTrip = types.find((type) => type.key === "ROAD_TRIP")!.id;
  const date = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const goa = await account.call<{ id: string }>("POST", "/trip-plans", {
    vehicleId: car.id,
    categoryId: roadTrip,
    title: "Goa",
    date,
    plannedDistanceKm: "600",
  });

  // Online once: the app installs, the warm-up keeps every page's first view.
  await page.goto("/garage");
  await expect(page.getByRole("heading", { level: 1, name: "Your garage" })).toBeVisible();
  await page.waitForFunction(CONTROLLED);
  await until(page, PREPARED);
  for (const key of ['"expenses","budgets"', '"providers","list",{"page":1}', '"trips","plans"']) {
    await until(page, KEPT, key, 90_000);
  }

  await context.setOffline(true);

  // Garage: an archived vehicle comes back.
  await page.reload();
  await page.getByRole("button", { name: /^Archived/ }).click();
  await page.getByRole("button", { name: "Restore" }).click();
  await keptHere(page);

  // Expenses: a budget and a category of your own.
  await page.goto("/expenses/budgets");
  await page.getByRole("button", { name: "Add budget" }).first().click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Limit").fill("9000");
  await dialog.getByRole("button", { name: "Save budget" }).click();
  await keptHere(page);
  await expect(page.getByRole("region", { name: "Waiting to sync" })).toBeVisible();

  await page.goto("/expenses/categories");
  await page.getByRole("button", { name: "Add category" }).first().click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Valet parking");
  await dialog.getByRole("combobox", { name: "Cost type" }).click();
  await page.getByRole("option", { name: /^Running cost/ }).click();
  await dialog.getByRole("button", { name: "Add category" }).click();
  await keptHere(page);

  // Maintenance: a workshop.
  await page.goto("/maintenance/workshops");
  await page.getByRole("button", { name: "Add workshop" }).first().click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Sharma Tyres & Wheels");
  await dialog.getByRole("button", { name: "Save workshop" }).click();
  await keptHere(page);

  // Trips: a trip type of your own and a planned trip.
  await page.goto(`/trips/plan?vehicle=${car.id}`);
  await page.getByRole("button", { name: "Manage trip types" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("New trip type").fill("Temple visits");
  await dialog.getByRole("button", { name: "Add" }).click();
  await keptHere(page);
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "Road trip" }).click();
  await page.getByLabel(/^Distance/).fill("540");
  await page.getByRole("button", { name: "Save plan" }).click();
  await keptHere(page);
  await expect(page).toHaveURL(/\/trips\/planner$/);

  // Settings: the theme, a reminder switch, and the profile name.
  await page.goto("/settings/appearance");
  await page.getByRole("radio", { name: "Light" }).click();
  await keptHere(page);
  await page.goto("/settings/notifications");
  await page.getByRole("switch", { name: "Daily email" }).click();
  await keptHere(page);
  await page.goto("/settings/account");
  await page.getByRole("button", { name: "Edit profile" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Arjun K. Mehta");
  await dialog.getByRole("button", { name: "Save" }).click();
  await keptHere(page);

  // All of it waits in the Sync centre, across a reload.
  await page.goto("/settings/sync");
  const waiting = page.getByRole("region", { name: "Waiting to sync" });
  for (const label of [
    "Budget",
    "Category · Valet parking",
    "Sharma Tyres & Wheels",
    "Trip type · Temple visits",
    "Settings",
    "Profile name",
  ]) {
    await expect(waiting.getByText(label, { exact: true }).first()).toBeVisible();
  }

  // Back online, everything is sent, once.
  await context.setOffline(false);
  await expect(waiting).toBeHidden({ timeout: 120_000 });
  await expect(page.getByText("Everything is synced")).toBeVisible();

  const vehicles = await account.call<{ id: string }[]>("GET", "/vehicles");
  expect(vehicles.map((vehicle) => vehicle.id).sort()).toEqual([car.id, old.id].sort());
  const budgets = await account.call<{ amount: string }[]>(
    "GET",
    `/expense-budgets?vehicleId=${car.id}`,
  );
  expect(budgets.map((budget) => budget.amount)).toEqual(["9000.00"]);
  const categories = await account.call<{ name: string }[]>(
    "GET",
    "/expense-categories?pageSize=100&includeInactive=true",
  );
  expect(categories.filter((row) => row.name === "Valet parking")).toHaveLength(1);
  const workshops = await account.call<{ name: string }[]>("GET", "/maintenance-providers");
  expect(workshops.map((row) => row.name)).toEqual(["Sharma Tyres & Wheels"]);
  const tripTypes = await account.call<{ name: string }[]>("GET", "/trip-categories?pageSize=100");
  expect(tripTypes.filter((row) => row.name === "Temple visits")).toHaveLength(1);
  const plans = await account.call<{ id: string; plannedDistanceKm: string | null }[]>(
    "GET",
    "/trip-plans?pageSize=100",
  );
  expect(plans.map((plan) => plan.plannedDistanceKm).sort()).toEqual(["540.0", "600.0"].sort());
  expect(plans.some((plan) => plan.id === goa.id)).toBe(true);
  const preferences = await account.call<{ theme: string; notifications: { email: boolean } }>(
    "GET",
    "/users/me/preferences",
  );
  expect(preferences.theme).toBe("LIGHT");
  expect(preferences.notifications.email).toBe(true);
  const me = await account.call<{ name: string }>("GET", "/users/me");
  expect(me.name).toBe("Arjun K. Mehta");
});
