import { expect, test } from "@playwright/test";

import { signUp } from "./helpers";

// Settings (docs/architecture/settings.md "Structure"): the overview, its search, and the
// category pages, on a desktop and a phone.

test("search finds a setting and opens its page scrolled to it", async ({ page }) => {
  await signUp(page.request, "Arjun Mehta");
  await page.goto("/settings");

  const search = page.getByRole("searchbox", { name: "Search settings" });
  await search.fill("daily email");
  await expect(page.getByRole("region", { name: "Notifications", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "You", exact: true })).toBeHidden();
  await search.press("Enter");

  await expect(page).toHaveURL(/\/settings\/notifications#daily-email$/);
  const row = page.locator("#daily-email");
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
  await expect(row.getByRole("switch", { name: "Daily email" })).toBeVisible();

  // Back returns to the results, as the query is in the address.
  await page.goBack();
  await expect(search).toHaveValue("daily email");

  await search.fill("tyre");
  await expect(page.getByText("No settings match “tyre”")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByRole("region", { name: "You", exact: true })).toBeVisible();
});

test("category pages lead to each other and back to the overview", async ({ page, isMobile }) => {
  await signUp(page.request, "Arjun Mehta");
  await page.goto("/settings");
  await page.getByRole("link", { name: /^Appearance/ }).click();
  await expect(page.getByRole("heading", { name: "Appearance", level: 1 })).toBeVisible();

  if (isMobile) {
    // Phones: no category list, the header's back arrow returns to the overview.
    await expect(page.getByRole("navigation", { name: "Settings" })).toBeHidden();
    await page.getByRole("link", { name: "Back to Settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    return;
  }
  const categories = page.getByRole("navigation", { name: "Settings" });
  await expect(categories.getByRole("link", { name: "Appearance" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await categories.getByRole("link", { name: "About" }).click();
  await expect(page.getByText("GNU Affero General Public License v3.0")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
});
