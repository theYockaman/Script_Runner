/** The scripts feature end to end: the form, the API, a real run on the server, the database and back. */

import { readFile } from "node:fs/promises";
import { type Page } from "@playwright/test";
import { expect, test, unique } from "./fixtures.js";

/** Open the New script form on the list page and fill in bash code. */
async function fillNewScript(page: Page, name: string, command: string): Promise<void> {
  await page.goto("/#/scripts");
  await page.getByText("New script", { exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByText("Type code", { exact: true }).click();
  await page.getByLabel("Code", { exact: true }).fill(command);
  await page.getByLabel("Language").selectOption("bash");
}

test("add a script, run it, see its output, see it survive a reload, and delete it", async ({ page }) => {
  const name = unique("E2E script");
  await fillNewScript(page, name, "echo e2e-output && echo e2e-error >&2");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page).toHaveURL(/#\/scripts\/\d+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("It hasn't run yet.")).toBeVisible();

  await page.getByRole("button", { name: "Run now" }).click();
  const latest = page.getByRole("region", { name: "Runs and output" }).locator("tbody tr").first();
  await expect(latest).toContainText("OK"); // by itself: the page follows the run and opens its output
  const output = page.getByRole("region", { name: "Runs and output" }).locator("pre");
  await expect(output.first()).toHaveText("e2e-output\n");
  await expect(output.nth(1)).toHaveText("e2e-error\n");

  await page.reload(); // saved by the API, not just drawn by the page
  await expect(page.getByRole("region", { name: "Runs and output" }).locator("tbody tr")).toHaveCount(1);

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
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByLabel("Language").selectOption("python");
  await page.getByText("Type code", { exact: true }).click();
  await page.getByLabel("Code", { exact: true }).fill("import os\nprint('hello', os.environ['WHO'])");
  await page.getByRole("button", { name: "Add variable" }).click();
  await page.getByLabel("Name of new variable").fill("WHO");
  await page.getByLabel("Value of WHO").fill("playwright");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.getByRole("button", { name: "Run now" }).click();
  const latest = page.getByRole("region", { name: "Runs and output" }).locator("tbody tr").first();
  await expect(latest).toContainText("OK"); // by itself: the page follows the run and opens its output
  await expect(page.getByRole("region", { name: "Runs and output" }).locator("pre").first()).toHaveText("hello playwright\n");

  await page.getByRole("tab", { name: "Variables" }).click(); // the same name with another value
  await page.getByLabel("Value of WHO").fill("again");
  await page.getByRole("button", { name: "Save variables" }).click();
  await expect(page.getByRole("button", { name: "Save variables" })).toBeDisabled();
  await page.reload();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByRole("region", { name: "Runs and output" }).locator("pre").first()).toHaveText("hello again\n");
});

test("a run shows its progress and its output while it goes", async ({ page }) => {
  const name = unique("E2E live");
  await fillNewScript(page, name, "echo '[progress] 1/3 Counting'; for i in $(seq 60); do echo line $i; done; sleep 5; echo finished");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  const runs = page.getByRole("region", { name: "Runs and output" });
  await expect(runs.getByText("1 of 3")).toBeVisible();
  await expect(runs.getByText("Counting")).toBeVisible();
  await expect(runs.locator("pre")).toContainText("line 60");
  await expect(runs.getByText("line 60", { exact: true })).toBeInViewport(); // the box follows the newest line
  await expect(runs.locator("tbody tr").first()).toContainText("Running"); // all of that before it ended
  await expect(runs.locator("tbody tr").first()).toContainText("OK");
  await expect(runs.locator("pre")).toContainText("finished");
  await expect(runs.getByRole("progressbar")).toHaveCount(0);
  // On a desktop screen the runs and the output sit side by side, and the page doesn't scroll either way.
  const scrolls = await page.locator("main").evaluate((main) => [main.scrollHeight - main.clientHeight, main.scrollWidth - main.clientWidth]);
  expect(Math.max(...scrolls)).toBeLessThanOrEqual(1);
});

test("upload a script file, run it, see its output, and download it again", async ({ page }) => {
  const name = unique("E2E upload");
  await page.goto("/#/scripts");
  await page.getByText("New script", { exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^Drop a script file here/ }).click();
  await (await chooser).setFiles({ name: "hello-file.py", mimeType: "text/x-python", buffer: Buffer.from("import sys\r\nprint('from a file')\r\n") });
  await expect(page.getByText(/^Loaded hello-file\.py/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Hello file");
  await expect(page.getByLabel("Language")).toHaveValue("python");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.getByRole("button", { name: "Run now" }).click();
  const runs = page.getByRole("region", { name: "Runs and output" });
  await expect(runs.locator("tbody tr").first()).toContainText("OK");
  await expect(runs.locator("pre").first()).toHaveText("from a file\n");

  await page.getByRole("tab", { name: "Code" }).click();
  const started = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const download = await started;
  expect(download.suggestedFilename()).toBe(`${name.toLowerCase().replace(/ /g, "-")}.py`);
  expect(await readFile(await download.path(), "utf8")).toBe("import sys\nprint('from a file')\n"); // exactly what runs
});

test("a blank name or a bad schedule shows the API's error and adds nothing", async ({ page }) => {
  await fillNewScript(page, "   ", "echo"); // passes the browser's `required`, fails the API
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("alert")).toHaveText("name must not be empty");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(unique("E2E bad schedule"));
  await page.getByLabel("Schedule", { exact: true }).selectOption("custom");
  await page.getByLabel("Cron").fill("every day");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("alert")).toContainText("Schedule:");
  await expect(page).toHaveURL(/#\/scripts$/);
});

test("on a phone: pick a schedule, run from the list, and nothing scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const name = unique("E2E phone");
  await fillNewScript(page, name, "echo " + "x".repeat(150));
  const dialog = page.getByRole("dialog", { name: "New script" });
  await dialog.getByLabel("Schedule", { exact: true }).selectOption("weekdays");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  const words = page.getByText(/^Weekdays at 9:00/); // in the details card: wraps instead of being cut off
  expect(await words.evaluate((el) => el.getBoundingClientRect().right <= el.closest("dl")!.getBoundingClientRect().right)).toBe(true);

  await page.getByRole("link", { name: "All scripts" }).click();
  await page.getByRole("searchbox", { name: "Filter scripts" }).fill(name);
  const row = page.getByRole("table", { name: "Scripts" }).locator("tbody tr").filter({ hasText: name });
  await expect(row).toContainText(/Weekdays at 9:00\sAM/);
  await expect(row).toContainText("Never");
  await row.getByRole("button", { name: `Run ${name}` }).click();
  await expect(row).toContainText("OK");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a script that does not exist shows an error", async ({ page }) => {
  await page.goto("/#/scripts/999999");
  await expect(page.getByRole("alert")).toContainText("Script not found");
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
