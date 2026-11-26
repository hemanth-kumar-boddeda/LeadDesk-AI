import { expect, test } from "@playwright/test";

// M1 smoke test. The full booking journey replaces this in M9.
test("demo page renders three zones", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByTestId("zone-chat")).toBeVisible();
  await expect(page.getByTestId("zone-agent")).toBeVisible();
  await expect(page.getByTestId("zone-intel")).toBeVisible();
});
