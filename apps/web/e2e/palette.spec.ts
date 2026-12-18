/** Command palette and shortcuts (#12), by keyboard only. */

import { expect, test } from "./fixtures.js";

test("open the palette, find a page, and go there by keyboard only", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("The API is healthy.")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const input = palette.getByRole("combobox", { name: "Command" });
  await expect(input).toBeFocused();
  await page.keyboard.type("sett");
  await expect(palette.getByRole("option")).toHaveCount(1);
  await expect(palette.getByRole("option", { selected: true })).toContainText("Go to Settings");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(palette).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("go");
  await page.keyboard.press("ArrowDown"); // Home, then Scripts
  await expect(palette.getByRole("option", { selected: true })).toContainText("Go to Scripts");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/scripts$/);

  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
});

test("? shows the shortcuts; shortcuts never fire while typing; n starts a script", async ({ page }) => {
  await page.goto("/#/scripts");
  await expect(page.getByText("New script", { exact: true })).toBeVisible();
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(help).toContainText("New script");
  await expect(help).toContainText("Open the command palette");
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);

  await page.keyboard.press("n"); // the page's own shortcut
  const title = page.getByRole("textbox", { name: "Name", exact: true });
  await expect(title).toBeFocused();
  await expect(title).toHaveValue(""); // the n wasn't typed
  await page.keyboard.type("n? fine");
  await expect(title).toHaveValue("n? fine"); // typing never triggers shortcuts
  await expect(help).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(title).toHaveCount(0); // the form is a dialog: Escape closes it
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("new script");
  await page.keyboard.press("Enter"); // the palette runs the page's action too
  await expect(title).toBeFocused();
});

test("the header's Commands button opens the palette for mouse users", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Commands/ }).click();
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
});
