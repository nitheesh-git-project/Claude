import { expect, type Page } from "@playwright/test";

/**
 * Open one closed row of a back-office screen (`Fold.tsx`) by its id.
 *
 * A row already open is left alone. The row is a native `<details>`, so it
 * opens before the page has hydrated too.
 */
export async function openFold(page: Page, id: string) {
  const fold = page.locator(`details#${id}`);
  await expect(fold).toBeVisible({ timeout: 60_000 });
  await expect(async () => {
    if (!(await fold.evaluate((d) => (d as HTMLDetailsElement).open))) {
      await fold.locator("> summary").click();
    }
    expect(await fold.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
  }).toPass({ timeout: 20_000 });
  return fold;
}
