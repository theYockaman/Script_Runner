/**
 * Confirm dialog and toasts (#11): Delete asks first; Cancel (or Escape) keeps the script;
 * confirming goes back to the list with a toast offering Undo, and the delete reaches the API
 * when the toast ends, or at once if the page is closed.
 */

import type { Page } from "@playwright/test";
import { BROWSER, expect, test, unique } from "./fixtures.js";

/** Add a script through the form (it opens the script's page); returns its id. */
async function openNewScript(page: Page, title: string): Promise<string> {
  await page.goto("/#/scripts");
  await page.getByText("New script", { exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(title);
  await page.getByText("Type code", { exact: true }).click();
  await page.getByLabel("Code", { exact: true }).fill("echo");
  await page.getByLabel("Language").selectOption("bash");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.locator(".toast", { hasText: "Script added" })).toBeVisible();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  return page.url().split("/").at(-1)!;
}

/** The script's status in the API (signed in with the page's session): 200 while it exists, 404 once deleted. */
async function apiStatus(page: Page, id: string): Promise<number> {
  return (await page.request.get(`/api/scripts/${id}`, { headers: BROWSER })).status();
}

test("cancel keeps the script, confirm deletes it, a toast confirms", async ({ page }) => {
  const title = unique("Confirm");
  const id = await openNewScript(page, title);

  await page.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this script?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused(); // a stray Enter destroys nothing
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete" })).toBeFocused(); // focus comes back
  await page.getByRole("button", { name: "Delete" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  expect(await apiStatus(page, id)).toBe(200);

  await page.getByRole("button", { name: "Delete" }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/#\/scripts$/);
  const toast = page.locator(".toast", { hasText: `Deleted “${title}”` });
  await expect(toast).toBeVisible();
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
  await toast.getByRole("button", { name: "Dismiss" }).click(); // ends the Undo window now
  await expect.poll(() => apiStatus(page, id)).toBe(404);
});

test("Undo brings the script back; the delete is never sent", async ({ page }) => {
  const title = unique("Undo");
  const id = await openNewScript(page, title);
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.locator(".toast", { hasText: `Deleted “${title}”` }).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
  await page.waitForTimeout(5500); // past the Undo window
  expect(await apiStatus(page, id)).toBe(200);
});

test("leaving the page during the Undo window still deletes", async ({ page }) => {
  const title = unique("Leave");
  const id = await openNewScript(page, title);
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".toast", { hasText: `Deleted “${title}”` })).toBeVisible();
  await expect(page).toHaveURL(/#\/scripts$/);
  await page.reload(); // pagehide sends it with keepalive
  await expect.poll(() => apiStatus(page, id)).toBe(404);
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
});
