/**
 * The scripts table end to end: the API sorts, filters and pages; the controls work by
 * keyboard and by mouse. Each test filters to scripts only it made, since tests share a database.
 */

import { BROWSER, expect, test, unique } from "./fixtures.js";

/** Make `count` scripts named "<prefix> 01".."<prefix> NN" through the API (as the signed-in page). */
async function seed(page: import("@playwright/test").Page, prefix: string, count: number): Promise<void> {
  for (let i = 1; i <= count; i++) {
    const response = await page.request.post("/api/scripts", { headers: BROWSER, data: { name: `${prefix} ${String(i).padStart(2, "0")}`, command: "echo" } });
    expect(response.status()).toBe(201);
  }
}

const titles = (page: import("@playwright/test").Page) => page.getByRole("table", { name: "Scripts" }).locator("tbody tr td:first-child a"); // the name, not the command under it

test("filter, sort and page by keyboard only", async ({ page }) => {
  const prefix = unique("kbd").replace(/\s+/g, "-");
  await seed(page, prefix, 30);
  await page.goto("/#/scripts");

  const filter = page.getByRole("searchbox", { name: "Filter scripts" });
  await filter.focus();
  await page.keyboard.type(prefix);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("1–25 of 30");
  await expect(titles(page).first()).toHaveText(`${prefix} 01`); // by name

  await page.keyboard.press("Tab"); // from the filter to its Clear button...
  await page.keyboard.press("Tab"); // ...then the first header button
  await expect(page.getByRole("button", { name: "Name" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "descending");
  await expect(titles(page).first()).toHaveText(`${prefix} 30`);
  await page.keyboard.press("Space"); // focus stayed on the header: press again to reverse
  await expect(page.getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "ascending");
  await expect(titles(page).first()).toHaveText(`${prefix} 01`);

  await page.getByRole("button", { name: "Next" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("26–30 of 30");
  await expect(titles(page)).toHaveText([26, 27, 28, 29, 30].map((n) => `${prefix} ${n}`));
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("1–25 of 30");
});

test("filter, sort and page by mouse; no matches says so", async ({ page }) => {
  const prefix = unique("mouse").replace(/\s+/g, "-");
  await seed(page, prefix, 3);
  await page.goto("/#/scripts");
  await page.getByRole("searchbox", { name: "Filter scripts" }).fill(prefix); // searches after a pause
  await expect(page.getByRole("status")).toHaveText("1–3 of 3");
  await page.getByRole("button", { name: "Name" }).click();
  await expect(titles(page)).toHaveText([3, 2, 1].map((n) => `${prefix} 0${n}`));
  await page.getByRole("button", { name: "Name" }).click();
  await expect(titles(page)).toHaveText([1, 2, 3].map((n) => `${prefix} 0${n}`));
  await titles(page).first().click();
  await expect(page.getByRole("heading", { name: `${prefix} 01` })).toBeVisible();

  await page.goto("/#/scripts");
  await page.getByRole("searchbox", { name: "Filter scripts" }).fill(`${prefix}-nothing`);
  await expect(page.getByRole("table", { name: "Scripts" }).locator("tbody tr")).toHaveText([`Nothing matches “${prefix}-nothing”.`]);
});
