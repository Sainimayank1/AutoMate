import { expect, type Page, test } from "@playwright/test";

import { addVehicle, signUp } from "./helpers";

/** Every Content-Security-Policy violation on the page, as the browser reports them. */
function violations(page: Page) {
  const found: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) found.push(message.text());
  });
  // Runs in the page (the tests have no DOM types): the browser's own report of each one.
  void page.addInitScript(`document.addEventListener("securitypolicyviolation", (event) =>
    console.error("Content Security Policy: " + event.violatedDirective + " " + event.blockedURI + " " + event.sourceFile + ":" + event.lineNumber));`);
  return found;
}

test("the app runs under its Content-Security-Policy", async ({ page }) => {
  const found = violations(page);
  const account = await signUp(page.request, "Arjun Mehta");
  await addVehicle(account);

  for (const path of [
    "/dashboard",
    "/fuel",
    "/fuel/stations",
    "/expenses",
    "/maintenance",
    "/trips",
    "/analytics",
    "/settings",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  }

  // A file uploaded to storage, then previewed in its frame.
  await page.goto("/documents/new");
  await page.getByLabel("Document name").fill("PUC certificate");
  await page.getByLabel("Files", { exact: true }).setInputFiles({
    name: "puc.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
  });
  await expect(page.getByRole("button", { name: "Remove puc.pdf" })).toBeVisible();
  // Saving opens the document, with the file's preview.
  await page.getByRole("button", { name: "Save to vault" }).click();
  await expect(page.getByTitle("Preview of puc.pdf")).toBeVisible();

  expect(found).toEqual([]);
});
