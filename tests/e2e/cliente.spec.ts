import { test, expect } from "@playwright/test";

test("un QR real lleva al aviso de cierre", async ({ page }) => {
  await page.goto("/p/token-que-no-existe");
  await expect(page).toHaveURL(/\/cerrado$/);
  await expect(page.getByText(/Cicalino cerró/)).toBeVisible();
});
