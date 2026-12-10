import { expect, test } from "@playwright/test";

import { addVehicle, signUp, visible } from "./helpers";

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
  await page.waitForFunction(CONTROLLED);

  await context.setOffline(true);
  await page.reload();
  // The shell comes from the cache and the session goes on offline: no trip to sign in.
  await expect(page.getByRole("heading", { level: 1, name: "Your garage" })).toBeVisible();
  await expect(page).toHaveURL(/\/garage$/);
  await expect(page.getByText(/^Offline · updated /)).toBeVisible();

  // Back online: the server confirms the session, and the page is live again.
  const confirmed = page.waitForResponse((r) => r.url().endsWith("/auth/refresh") && r.ok());
  await context.setOffline(false);
  await confirmed;
  await expect(page.getByText(/^Offline · /)).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "No vehicles yet" })).toBeVisible();
});

test("pages seen online open offline with their data; others say they aren't saved", async ({
  page,
  context,
}) => {
  const account = await signUp(page.request, "Arjun Mehta");
  await addVehicle(account);
  await page.goto("/garage");
  await expect(page.getByRole("heading", { level: 2, name: /Victoris/ })).toBeVisible();
  await page.waitForFunction(CONTROLLED);

  await context.setOffline(true);
  await page.reload();
  // The garage comes from this device, with how old it is.
  await expect(page.getByRole("heading", { level: 2, name: /Victoris/ })).toBeVisible();
  await expect(page.getByText(/^Offline · updated /)).toBeVisible();

  // Never opened (and not prepared ahead): said plainly, and it loads once back online.
  await page.goto("/maintenance/workshops");
  await expect(page.getByText("Not available offline")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("Not available offline")).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText("Couldn't load workshops")).toBeHidden();
});

// Functions, not strings: the app's CSP refuses evaluating strings in the page.
/** The app's service worker controls the page. */
const CONTROLLED = () => navigator.serviceWorker.controller !== null;

/** True once the warm-up has finished and kept its full copies (offline.md §5). */
const PREPARED = async () => {
  const name = (await indexedDB.databases())
    .map((db) => db.name)
    .find((db) => db?.startsWith("automate-offline:"));
  if (!name) return false;
  return new Promise<boolean>((resolve) => {
    const open = indexedDB.open(name);
    open.onerror = () => resolve(false);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("queries")) {
        db.close();
        return resolve(false);
      }
      const read = db.transaction("queries").objectStore("queries").get("meta-warm-up");
      read.onsuccess = () => {
        db.close();
        resolve(!!read.result);
      };
      read.onerror = () => {
        db.close();
        resolve(false);
      };
    };
  });
};

test("lists filter offline, with filters never used online", async ({ page, context }) => {
  const account = await signUp(page.request, "Arjun Mehta");
  await addVehicle(account); // one fill-up, so one fuel expense of ₹3,129.60
  await page.goto("/garage");
  await expect(page.getByRole("heading", { level: 2, name: /Victoris/ })).toBeVisible();
  await page.waitForFunction(CONTROLLED);
  await page.waitForFunction(PREPARED);

  await context.setOffline(true);
  await page.goto("/expenses/transactions?vehicle=all&source=FUEL");
  await expect(visible(page, "₹3,129.60")).toBeVisible();
  await expect(page.getByText(/^Offline · updated /)).toBeVisible();
  await page.goto("/expenses/transactions?vehicle=all&source=MANUAL");
  await expect(page.getByText("No expenses match these filters")).toBeVisible();
});

test("a fill-up saved offline waits on this device, then syncs once the connection is back", async ({
  page,
  context,
}) => {
  const account = await signUp(page.request, "Arjun Mehta");
  await addVehicle(account); // last reading 8,300 km
  await page.goto("/fuel");
  await expect(page.getByText(/Full-tank mileage tracking/)).toBeVisible();
  await page.waitForFunction(CONTROLLED);
  await page.waitForFunction(PREPARED);

  await context.setOffline(true);
  await page.goto("/fuel/new");
  await page.getByLabel("Odometer reading").fill("8760");
  await page.getByLabel("Quantity (L)").fill("32.4");
  await page.getByRole("button", { name: "Save fuel log" }).click();

  // Kept on the device, said so, and shown apart from the server's figures.
  await expect(
    page.getByText("Saved on this device. It will sync when you're back online."),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/fuel$/);
  const waiting = page.getByRole("region", { name: "Waiting to sync" });
  await expect(waiting.getByText(/^Fill-up · \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();

  // A reload doesn't lose it; the header says so and opens the Sync centre, which lists it.
  await page.reload();
  await expect(waiting.getByText(/^Fill-up · /)).toBeVisible();
  await page.getByRole("link", { name: "Offline · 1 waiting" }).click();
  await expect(page.getByRole("heading", { name: "Sync centre" })).toBeVisible();
  await expect(waiting.getByText(/^Fill-up · /)).toBeVisible();

  // Back online it's sent: off the waiting list, onto the recently synced one.
  await context.setOffline(false);
  await expect(waiting).toBeHidden({ timeout: 60_000 });
  await expect(page.getByText("Everything is synced")).toBeVisible();
  const recent = page.getByRole("region", { name: "Recently synced" });
  await expect(recent.getByText(/^Fill-up · /)).toBeVisible();

  // And it's in the history, from the server.
  await page.goto("/fuel");
  await expect(visible(page, "8,760 km")).toBeVisible({ timeout: 30_000 });
});

const PDF = { mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") };

test("a receipt added offline waits on this device, then uploads once back online", async ({
  page,
  context,
}) => {
  const account = await signUp(page.request, "Arjun Mehta");
  await addVehicle(account); // its fill-up makes a fuel expense
  const [expense] = await account.call<{ id: string }[]>("GET", "/expenses");
  await page.goto(`/expenses/transactions/${expense!.id}`);
  const upload = page.getByLabel("Upload receipts");
  await expect(upload).toBeAttached();
  await page.waitForFunction(CONTROLLED);

  await context.setOffline(true);
  await upload.setInputFiles({ name: "receipt.pdf", ...PDF });
  await expect(
    page.getByText("Saved on this device. It will upload when you're back online."),
  ).toBeVisible();
  const waiting = page.getByRole("region", { name: "Waiting to sync" });
  await expect(waiting.getByText("receipt.pdf")).toBeVisible();

  await context.setOffline(false);
  await expect(waiting).toBeHidden({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Open receipt.pdf" }).first()).toBeVisible({
    timeout: 30_000,
  });
});

test("a document saved offline with a file is created, then gets the file, once back online", async ({
  page,
  context,
}) => {
  const account = await signUp(page.request, "Arjun Mehta");
  await addVehicle(account);
  await page.goto("/documents");
  await page.waitForFunction(CONTROLLED);
  await page.waitForFunction(PREPARED);
  await page.goto("/documents/new");
  await expect(page.getByLabel("Document name")).toBeVisible();

  await context.setOffline(true);
  await page.getByLabel("Document name").fill("PUC certificate");
  await page.getByLabel("Files", { exact: true }).setInputFiles({ name: "puc.pdf", ...PDF });
  await expect(page.getByText("Uploads when you're back online")).toBeVisible();
  await page.getByRole("button", { name: "Save to vault" }).click();

  await expect(
    page.getByText("Saved on this device. It will sync when you're back online."),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/documents$/);
  const waiting = page.getByRole("region", { name: "Waiting to sync" });
  await expect(waiting.getByText("PUC certificate")).toBeVisible();
  await expect(waiting.getByText("puc.pdf")).toBeVisible();

  // The document first, then its file joins it.
  await context.setOffline(false);
  await expect(waiting).toBeHidden({ timeout: 60_000 });
  const [document] = await account.call<{ name: string; files: { fileName: string }[] }[]>(
    "GET",
    "/documents",
  );
  expect(document).toMatchObject({ name: "PUC certificate", files: [{ fileName: "puc.pdf" }] });
});

test("a reminder marked done offline moves to its next date once, back online", async ({
  page,
  context,
}) => {
  const account = await signUp(page.request, "Arjun Mehta");
  const due = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const reminder = await account.call<{ id: string }>("POST", "/reminders", {
    title: "Renew FASTag KYC",
    dueDate: due,
    repeat: "MONTHLY",
    remindDaysBefore: 3,
  });
  await page.goto("/notifications/reminders");
  await expect(page.getByText("Renew FASTag KYC")).toBeVisible();
  await page.waitForFunction(CONTROLLED);

  await context.setOffline(true);
  await page.getByRole("button", { name: "Mark done" }).click();
  await expect(
    page.getByText("Saved on this device. It will sync when you're back online."),
  ).toBeVisible();
  const waiting = page.getByRole("region", { name: "Waiting to sync" });
  await expect(waiting.getByText("Marked done")).toBeVisible();

  await context.setOffline(false);
  await expect(waiting).toBeHidden({ timeout: 60_000 });
  const after = await account.call<{ dueDate: string }>("GET", `/reminders/${reminder.id}`);
  // A month on: moved, and only once.
  const days = (Date.parse(after.dueDate) - Date.parse(due)) / 86_400_000;
  expect(days).toBeGreaterThanOrEqual(28);
  expect(days).toBeLessThanOrEqual(31);
});
