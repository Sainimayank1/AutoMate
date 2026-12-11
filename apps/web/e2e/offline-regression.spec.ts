import { type BrowserContext, expect, type Page, test } from "@playwright/test";

import {
  type Account,
  addVehicle,
  API,
  CONTROLLED,
  KEPT,
  PREPARED,
  signIn,
  signUp,
  visible,
} from "./helpers";

/**
 * The offline regression (docs/offline-readiness-assessment.md §10.1): the brief's core scenario,
 * the API failing mid-sync, a reload or a closed tab mid-sync, two devices, and switching
 * accounts with changes waiting. Needs a preview of a build made with VITE_OFFLINE=true.
 */
test.skip(
  process.env.VITE_OFFLINE !== "true" || !process.env.E2E_BASE_URL,
  "needs a preview of a build made with VITE_OFFLINE=true",
);

const SAVED_HERE = "Saved on this device. It will sync when you're back online.";
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

type Expense = { id: string; title: string | null; amount: string };

async function category(account: Account, name: string) {
  const categories = await account.call<{ id: string; name: string }[]>(
    "GET",
    "/expense-categories",
  );
  return categories.find((item) => item.name === name)!.id;
}

async function addExpense(account: Account, vehicleId: string, title: string, amount: string) {
  return account.call<Expense>("POST", "/expenses", {
    allocation: { mode: "single", vehicleId },
    categoryId: await category(account, "Daily usage"),
    title,
    amount,
    date: today(),
  });
}

const expenses = (account: Account) => account.call<Expense[]>("GET", "/expenses?pageSize=100");

/** Fills the expense form, as a person would, and saves it. */
async function logExpense(page: Page, title: string, amount: string) {
  await page.goto("/expenses/new");
  await page.getByRole("radio", { name: "Daily usage" }).click();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Amount").fill(amount);
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText(SAVED_HERE).last()).toBeVisible();
}

/** Opens AutoMate online and waits until it can open offline with the account's data. */
async function prepared(page: Page, path = "/") {
  await page.goto(path);
  await page.waitForFunction(CONTROLLED);
  await page.waitForFunction(PREPARED);
}

test("the core scenario: offline creates, edits and deletes survive a restart and sync once", async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  const account = await signUp(page.request, "Arjun Mehta");
  const vehicle = await addVehicle(account); // last reading 8,300 km
  const edited = await addExpense(account, vehicle.id, "FASTag top-up", "500");
  const deleted = await addExpense(account, vehicle.id, "Car wash", "300");

  // 1–2. Online, with the records it will change opened once (their pages are then kept).
  await prepared(page);
  for (const expense of [edited, deleted]) {
    await page.goto(`/expenses/transactions/${expense.id}`);
    await expect(visible(page, expense.title!)).toBeVisible();
    await page.waitForFunction(KEPT, `"detail","${expense.id}"`);
  }

  // 3–5. No connection: a reload still opens AutoMate, and the modules open with their data.
  await context.setOffline(true);
  await page.reload();
  await expect(visible(page, /Victoris/)).toBeVisible();
  for (const [path, text] of [
    ["/", "Victoris"],
    ["/fuel", "8,300 km"],
    ["/expenses", "FASTag top-up"],
    ["/maintenance", "Maintenance"],
    ["/trips", "Trips"],
    ["/documents", "Documents"],
  ] as const) {
    await page.goto(path);
    await expect(visible(page, text)).toBeVisible();
    // Everything on the page has loaded from the device: no skeleton left, nothing missing.
    await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
    await expect(page.getByText("Not available offline"), path).toHaveCount(0);
  }

  // 6. Fuel.
  await page.goto("/fuel/new");
  await page.getByLabel("Odometer reading").fill("8760");
  await page.getByLabel("Quantity (L)").fill("32.4");
  await page.getByRole("button", { name: "Save fuel log" }).click();
  await expect(page.getByText(SAVED_HERE).last()).toBeVisible();

  // 7. An expense.
  await logExpense(page, "Select Citywalk parking", "80");

  // 8. Maintenance.
  await page.goto("/maintenance/records/new");
  await page.getByRole("combobox", { name: "What it's for" }).click();
  await page.getByRole("option", { name: "Engine oil", exact: true }).click();
  await page.getByLabel("Title").fill("Oil top-up");
  await page.getByLabel("Odometer").fill("8780");
  await page.getByLabel("Parts").fill("450");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByText(SAVED_HERE).last()).toBeVisible();

  // 9. A trip.
  await page.goto("/trips/new");
  await page.getByRole("radio", { name: "Distance", exact: true }).click();
  await page.getByRole("combobox", { name: "Trip type" }).click();
  await page.getByRole("option", { name: "Road trip" }).click();
  await page.getByLabel("Title").fill("Gurugram to Sohna");
  await page.getByLabel(/^Distance/).fill("42");
  await page.getByRole("button", { name: "Save trip" }).click();
  await expect(page.getByText(SAVED_HERE).last()).toBeVisible();

  // 10. An edit.
  await page.goto(`/expenses/${edited.id}/edit`);
  const amount = page.getByLabel("Amount");
  await amount.fill("550");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(SAVED_HERE).last()).toBeVisible();

  // 11. A delete.
  await page.goto(`/expenses/transactions/${deleted.id}`);
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(
    page.getByText("Deleted on this device. It will sync when you're back online.").last(),
  ).toBeVisible();

  // 12–13. Closed and opened again, still offline: every change is still here.
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("/settings/sync");
  await expect(reopened.getByRole("link", { name: "Offline · 6 waiting" })).toBeVisible();
  const waiting = reopened.getByRole("region", { name: "Waiting to sync" });
  for (const text of [
    /^Fill-up · /,
    "Select Citywalk parking",
    "Oil top-up",
    "Gurugram to Sohna",
    "FASTag top-up",
    "Car wash",
  ]) {
    await expect(waiting.getByText(text)).toBeVisible();
  }

  // 14–15. Back online, it syncs by itself.
  await context.setOffline(false);
  await expect(waiting).toBeHidden({ timeout: 90_000 });
  await expect(reopened.getByText("Everything is synced")).toBeVisible();

  // 16–17. The server has each change once, as made.
  const fills = await account.call<{ odometerKm: number }[]>(
    "GET",
    `/vehicles/${vehicle.id}/fuel-entries`,
  );
  expect(fills.map((fill) => fill.odometerKm).sort()).toEqual([8300, 8760]);
  const records = await account.call<{ title: string; odometerKm: number }[]>(
    "GET",
    `/vehicles/${vehicle.id}/service-records`,
  );
  expect(records).toMatchObject([{ title: "Oil top-up", odometerKm: 8780 }]);
  const trips = await account.call<{ title: string }[]>("GET", "/trips");
  expect(trips).toMatchObject([{ title: "Gurugram to Sohna" }]);
  const rows = await expenses(account);
  const titled = (title: string) => rows.filter((row) => row.title === title);
  expect(titled("Select Citywalk parking")).toHaveLength(1);
  expect(titled("FASTag top-up")).toMatchObject([{ amount: "550.00" }]);
  expect(titled("Car wash")).toEqual([]);
  expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
});

test.describe("failures while syncing", () => {
  test.skip(({ isMobile }) => isMobile, "the same engine on every screen: desktop only");

  test("a 500, an answer lost after the server saved it and a 429 make nothing twice", async ({
    page,
    context,
  }) => {
    const account = await signUp(page.request, "Arjun Mehta");
    await addVehicle(account);
    await prepared(page, "/expenses");

    await context.setOffline(true);
    await logExpense(page, "Parking A", "50");
    await logExpense(page, "Parking B", "60");
    const waiting = page.getByRole("region", { name: "Waiting to sync" });
    await expect(waiting.getByText("Parking B")).toBeVisible();

    // The first sends fail three ways; the API answers normally after that.
    let posts = 0;
    await context.route(`${API}/expenses`, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts++;
      if (posts === 1) {
        return route.fulfill({
          status: 500,
          json: { success: false, error: { code: "INTERNAL_ERROR", message: "Down" } },
        });
      }
      if (posts === 2) {
        await route.fetch(); // saved on the server; its answer never arrives
        return route.abort("connectionreset");
      }
      if (posts === 3) {
        return route.fulfill({
          status: 429,
          headers: { "retry-after": "1" },
          json: { success: false, error: { code: "RATE_LIMITED", message: "Slow down" } },
        });
      }
      return route.continue();
    });

    await context.setOffline(false);
    await expect(waiting).toBeHidden({ timeout: 90_000 });
    expect(posts).toBeGreaterThanOrEqual(5);
    const rows = await expenses(account);
    expect(rows.filter((row) => row.title === "Parking A")).toHaveLength(1);
    expect(rows.filter((row) => row.title === "Parking B")).toHaveLength(1);
  });

  for (const how of ["reload", "close the tab"] as const) {
    test(`${how} while a change is being sent: it's sent again once, never twice`, async ({
      page,
      context,
    }) => {
      const account = await signUp(page.request, "Arjun Mehta");
      await addVehicle(account);
      await prepared(page, "/expenses");

      await context.setOffline(true);
      await logExpense(page, "Parking C", "70");

      // The server takes it, and the page goes before the answer comes.
      let taken: () => void;
      const received = new Promise<void>((resolve) => (taken = resolve));
      await context.route(`${API}/expenses`, async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        await route.fetch();
        taken();
      });
      // Coming back online refreshes the session first. A reload in the middle of that would
      // send a refresh token the server has already rotated: it signs out (reuse detection,
      // authentication.md), which isn't what this checks. So the session settles first.
      let refreshing = 0;
      const auth = (request: { url: () => string }) => request.url().endsWith("/auth/refresh");
      page.on("request", (request) => auth(request) && refreshing++);
      page.on("requestfinished", (request) => auth(request) && refreshing--);
      page.on("requestfailed", (request) => auth(request) && refreshing--);
      await context.setOffline(false);
      await received;
      await expect.poll(() => refreshing).toBe(0);
      await context.unrouteAll({ behavior: "ignoreErrors" });
      // One page load: a second straight after it would cut the first's session refresh short.
      let current = page;
      if (how === "close the tab") {
        await page.close();
        current = await context.newPage();
      }
      await current.goto("/settings/sync");
      await expect(current.getByText("Everything is synced")).toBeVisible({ timeout: 60_000 });
      await expect(
        current.getByRole("region", { name: "Recently synced" }).getByText("Parking C"),
      ).toBeVisible();
      const rows = await expenses(account);
      expect(rows.filter((row) => row.title === "Parking C")).toHaveLength(1);
    });
  }
});

test.describe("two devices, one account", () => {
  test.skip(({ isMobile }) => isMobile, "desktop only");

  test("an offline edit meets an online one: the conflict is shown, and resolving keeps both sides' other changes", async ({
    page,
    browser,
  }) => {
    const account = await signUp(page.request, "Arjun Mehta");
    const vehicle = await addVehicle(account);
    const expense = await addExpense(account, vehicle.id, "FASTag top-up", "500");
    const other: BrowserContext = await browser.newContext();
    const laptop = await other.newPage();
    await signIn(laptop.request, account);

    // Both have it.
    for (const device of [page, laptop]) {
      await device.goto(`/expenses/transactions/${expense.id}`);
      await expect(visible(device, "FASTag top-up")).toBeVisible();
    }
    await prepared(page, `/expenses/transactions/${expense.id}`);

    // The phone, offline, changes the amount.
    await page.context().setOffline(true);
    await page.goto(`/expenses/${expense.id}/edit`);
    await page.getByLabel("Amount").fill("550");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(SAVED_HERE).last()).toBeVisible();

    // The laptop, online, changes the amount and the title.
    await laptop.goto(`/expenses/${expense.id}/edit`);
    await laptop.getByLabel("Amount").fill("600");
    await laptop.getByLabel("Title").fill("FASTag top-up (Paytm)");
    await laptop.getByRole("button", { name: "Save changes" }).click();
    await expect(laptop).toHaveURL(new RegExp(`/expenses/transactions/${expense.id}$`));

    // Back online, the phone doesn't overwrite it: it asks.
    await page.context().setOffline(false);
    await page.getByRole("link", { name: "1 to review" }).click({ timeout: 60_000 });
    const waiting = page.getByRole("region", { name: "Waiting to sync" });
    await waiting.getByRole("button", { name: "Review" }).click();
    // Only the amount: the title was the laptop's change alone, so it isn't the phone's to undo.
    const review = page.getByRole("dialog");
    await expect(review.getByText("550", { exact: true })).toBeVisible();
    await expect(review.getByText("600.00", { exact: true })).toBeVisible();
    await expect(review.getByText("Title", { exact: true })).toHaveCount(0);
    await review.getByRole("button", { name: "Keep mine" }).click();
    await expect(waiting).toBeHidden({ timeout: 60_000 });

    // The phone's amount, and the laptop's title: neither side lost the other's change.
    await expect
      .poll(async () => (await expenses(account)).find((row) => row.id === expense.id), {
        timeout: 30_000,
      })
      .toMatchObject({ amount: "550.00", title: "FASTag top-up (Paytm)" });
    await other.close();
  });
});

test.describe("switching accounts", () => {
  test.skip(({ isMobile }) => isMobile, "desktop only");

  test("changes waiting for one account are never sent as another, and sync when it's back", async ({
    page,
    context,
    request,
  }) => {
    const arjun = await signUp(page.request, "Arjun Mehta");
    await addVehicle(arjun);
    const priya = await signUp(request, "Priya Sharma");
    await prepared(page, "/expenses");

    await context.setOffline(true);
    await logExpense(page, "Parking D", "40");

    // Online, but the API takes no expense: it stays waiting.
    let sent = 0;
    await context.route(`${API}/expenses`, (route) => {
      if (route.request().method() !== "POST") return route.continue();
      sent++;
      return route.abort("connectionrefused");
    });
    await context.setOffline(false);
    await expect.poll(() => sent).toBeGreaterThan(0);

    // Arjun signs out everywhere: that keeps his changes on the device.
    await page.goto("/settings/security");
    await page.getByRole("button", { name: "Sign out everywhere" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Sign out everywhere" })
      .click();
    await expect(page).toHaveURL(/\/login/);

    // Priya signs in here: told of them, and none is sent as her.
    const before = sent;
    await page.getByLabel("Email address").fill(priya.email);
    await page.getByLabel("Password", { exact: true }).fill(priya.password);
    await page.getByRole("button", { name: "Sign in to AutoMate" }).click();
    await expect(
      page.getByText(/Another account has changes waiting on this device/),
    ).toBeVisible();
    await page.goto("/settings/sync");
    await expect(page.getByText("Everything is synced")).toBeVisible();
    expect(sent).toBe(before);
    expect((await expenses(priya)).filter((row) => row.title === "Parking D")).toEqual([]);

    // Priya signs out; Arjun signs back in, and his change goes, once.
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await page.getByLabel("Email address").fill(arjun.email);
    await page.getByLabel("Password", { exact: true }).fill(arjun.password);
    await page.getByRole("button", { name: "Sign in to AutoMate" }).click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto("/settings/sync");
    await expect(page.getByText("Everything is synced")).toBeVisible({ timeout: 60_000 });
    // Checked with a new session: signing out everywhere ended the first.
    const again = await signIn(request, arjun);
    expect((await expenses(again)).filter((row) => row.title === "Parking D")).toHaveLength(1);
    expect((await expenses(priya)).filter((row) => row.title === "Parking D")).toEqual([]);
  });
});
