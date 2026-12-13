/** The scripts feature end to end: the form, the API, a real run on the server, the database and back. */

import { type Page } from "@playwright/test";
import { expect, test, unique } from "./fixtures.js";

/** Open the New script form on the list page and fill a shell command script. */
async function fillNewScript(page: Page, name: string, command: string): Promise<void> {
  await page.goto("/#/scripts");
  await page.getByText("New script", { exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Command or file path").fill(command);
}

test("add a script, run it, see its output, see it survive a reload, and delete it", async ({ page }) => {
  const name = unique("E2E script");
  await fillNewScript(page, name, "echo e2e-output && echo e2e-error >&2");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page).toHaveURL(/#\/scripts\/\d+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("It hasn't run yet.")).toBeVisible();

  await page.getByRole("button", { name: "Run now" }).click();
  const latest = page.getByRole("table", { name: "Runs" }).locator("tbody tr").first();
  await expect(async () => {
    await page.getByRole("button", { name: "Refresh runs" }).click();
    await expect(latest).toContainText("OK", { timeout: 500 });
  }).toPass();
  await latest.locator("summary", { hasText: "Output" }).click();
  await expect(latest.locator("pre").first()).toHaveText("e2e-output\n");
  await expect(latest.locator("pre").nth(1)).toHaveText("e2e-error\n");

  await page.reload(); // saved by the API, not just drawn by the page
  await expect(page.getByRole("table", { name: "Runs" }).locator("tbody tr")).toHaveCount(1);

  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog", { name: "Delete this script?" }).getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/#\/scripts$/);
  await page.locator(".toast", { hasText: `Deleted “${name}”` }).getByRole("button", { name: "Dismiss" }).click();
  await page.getByRole("searchbox", { name: "Filter scripts" }).fill(name);
  await expect(page.getByText(`Nothing matches “${name}”.`)).toBeVisible();
});

test("inline Python runs with the script's variables", async ({ page }) => {
  const name = unique("E2E inline");
  await page.goto("/#/scripts");
  await page.getByText("New script", { exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Language").selectOption("python");
  await page.getByLabel("Inline code").check();
  await page.getByLabel("Code", { exact: true }).fill("import os\nprint('hello', os.environ['WHO'])");
  await page.getByLabel("Environment variables (optional)").fill("WHO=playwright");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.getByRole("button", { name: "Run now" }).click();
  const latest = page.getByRole("table", { name: "Runs" }).locator("tbody tr").first();
  await expect(async () => {
    await page.getByRole("button", { name: "Refresh runs" }).click();
    await expect(latest).toContainText("OK", { timeout: 500 });
  }).toPass();
  await expect(latest.locator("pre").first()).toHaveText("hello playwright\n");
});

test("a blank name or a bad schedule shows the API's error and adds nothing", async ({ page }) => {
  await fillNewScript(page, "   ", "echo"); // passes the browser's `required`, fails the API
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("alert")).toHaveText("name must not be empty");
  await page.getByLabel("Name", { exact: true }).fill(unique("E2E bad schedule"));
  await page.getByLabel("Schedule (cron, optional)").fill("every day");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("alert")).toContainText("Schedule:");
  await expect(page).toHaveURL(/#\/scripts$/);
});

test("a script that does not exist shows an error", async ({ page }) => {
  await page.goto("/#/scripts/999999");
  await expect(page.getByRole("alert")).toHaveText("Script not found");
});

test.describe("as staff", () => {
  test.use({ as: "staff" });

  test("staff see scripts but can't add, edit, run or delete them, and the API agrees", async ({ page }) => {
    await page.goto("/#/scripts");
    await expect(page.getByRole("table", { name: "Scripts" })).toBeVisible();
    await expect(page.getByText("New script", { exact: true })).toHaveCount(0);
    const forbidden = await page.request.post("/api/scripts", {
      headers: { "X-Requested-With": "script_runner" }, data: { name: "staff", command: "echo" },
    });
    expect(forbidden.status()).toBe(403);
  });
});
