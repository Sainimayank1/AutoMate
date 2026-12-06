import { expect, test } from "@playwright/test";

import { addVehicle, signUp } from "./helpers";

test("a quick-add link opened signed out lands on its form after signing in", async ({ page }) => {
  const arjun = await signUp(page.request, "Arjun Mehta");
  const car = await addVehicle(arjun);
  await page.context().clearCookies();

  const link = `/expenses/new?category=parking&vehicle=${car.id}`;
  await page.goto(link);
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email address").fill(arjun.email);
  await page.getByLabel("Password", { exact: true }).fill(arjun.password);
  await page.getByRole("button", { name: "Sign in to AutoMate" }).click();

  await expect(page).toHaveURL(link);
  await expect(page.getByRole("combobox", { name: /Subcategory/ })).toHaveText("Parking");
  await expect(page.getByText(/in this link isn't available/)).toHaveCount(0);
});
