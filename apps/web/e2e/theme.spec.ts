/** The theme on Settings (#10): it applies at once, survives a reload, and is in place before the app runs. */

import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";

/** How bright the page background is, 0 (black) to 255 (white). */
async function brightness(page: Page): Promise<number> {
  const color = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const [r, g, b] = (color.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

const html = (page: Page) => page.locator("html");

test("switching the theme changes it at once and survives a reload, before the app runs", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/#/settings");
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
  await expect(html(page)).not.toHaveAttribute("data-theme");
  expect(await brightness(page)).toBeGreaterThan(200);

  await page.getByRole("radio", { name: "Dark" }).check();
  await expect(html(page)).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => brightness(page)).toBeLessThan(60);

  await page.reload();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await expect(html(page)).toHaveAttribute("data-theme", "dark");

  // With the app's JavaScript blocked, only public/theme.js in <head> can have set the theme.
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.reload();
  await expect(html(page)).toHaveAttribute("data-theme", "dark");
  expect(await brightness(page)).toBeLessThan(60);
  await expect(page.getByRole("radio")).toHaveCount(0); // the app really didn't run
});

test("System follows the device; Light overrides a dark device; the arrow keys choose", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/#/settings");
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
  expect(await brightness(page)).toBeLessThan(60);

  await page.getByRole("radio", { name: "System" }).focus();
  await page.keyboard.press("ArrowRight"); // radios: arrow keys move and choose
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
  await expect(html(page)).toHaveAttribute("data-theme", "light");
  await expect.poll(() => brightness(page)).toBeGreaterThan(200);

  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
  await expect(html(page)).not.toHaveAttribute("data-theme");
  await page.reload();
  expect(await brightness(page)).toBeLessThan(60);
});
