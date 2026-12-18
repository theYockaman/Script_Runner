/** The shell, Home, Settings and not-found pages against the real API. */

import { expect, test } from "./fixtures.js";

test.describe("signed out", () => {
  test.use({ as: null });

  test("Settings works without signing in", async ({ page }) => {
    await page.goto("/#/settings");
    await page.getByRole("button", { name: "Save and test" }).click();
    await expect(page.getByRole("status")).toHaveText("Connected.");
  });
});

test("Home shows the API's health", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/^Home · /);
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByText("The API is healthy.")).toBeVisible();
  await expect(page.getByText("Database: ok", { exact: true })).toBeVisible();
});

test("the sidebar links move between pages and mark the current one", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation");
  await nav.getByRole("link", { name: "Scripts" }).click();
  await expect(page).toHaveURL(/#\/scripts$/);
  await expect(page.getByRole("heading", { name: "Scripts" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Scripts" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
});

test("an unknown address shows the not-found page", async ({ page }) => {
  await page.goto("/#/no-such-page");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go home" }).click();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
});
