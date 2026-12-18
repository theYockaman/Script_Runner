/**
 * The audit log end to end (#9): adding, editing and deleting a script each leave one entry,
 * seen on the script's own page and, after the delete, in the admin's Audit page.
 */

import { ADMIN, BROWSER, expect, signIn, test, unique } from "./fixtures.js";

test.describe("as staff", () => {
  test.use({ as: "staff" });

  test("staff see a script's history on its page; the Audit page is admins only", async ({ page, request }) => {
    const name = unique("Audited");
    await signIn(request, ADMIN); // `request` has a cookie jar of its own: the admin, in another "browser"
    const added = await request.post("/api/scripts", { headers: BROWSER, data: { name, command: "echo first" } });
    expect(added.status()).toBe(201);
    const id = (await added.json()).id as number;
    await request.patch(`/api/scripts/${id}`, { headers: BROWSER, data: { command: "echo second" } });

    await page.goto(`/#/scripts/${id}`);
    await page.getByRole("tab", { name: "History" }).click();
    const history = page.getByRole("table", { name: "History" });
    await expect(history.locator("tbody tr")).toHaveCount(2);
    await expect(history.locator("tbody tr").first()).toContainText("Command: echo second");
    await expect(history.locator("tbody tr").first()).toContainText(ADMIN.username);
    await history.getByRole("button", { name: "Details" }).first().click();
    await expect(history.getByText("echo first → echo second")).toBeVisible();
    await expect(history.getByText(`${ADMIN.username} via web`)).toBeVisible();
    await expect(page.getByText("Edit", { exact: true })).toHaveCount(0);

    await page.goto("/#/audit");
    await expect(page.getByRole("alert")).toHaveText("Admins only");
    await expect(page.getByRole("navigation").getByRole("link", { name: "Audit", exact: true })).toHaveCount(0);
  });
});

test("add, edit and delete each leave one entry in the Audit page", async ({ page }) => {
  const name = unique("Logged");
  await page.goto("/#/scripts");
  await page.getByText("New script", { exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByText("Type code", { exact: true }).click();
  await page.getByLabel("Code", { exact: true }).fill("echo logged");
  await page.getByLabel("Language").selectOption("bash");
  await page.getByRole("button", { name: "Add script" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByText("Edit", { exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(`${name} v2`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: `${name} v2` })).toBeVisible();
  const id = page.url().split("/").at(-1)!;
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog", { name: "Delete this script?" }).getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/#\/scripts$/);
  // The delete is sent when its Undo toast ends; Dismiss ends it now.
  await page.locator(".toast", { hasText: `Deleted “${name} v2”` }).getByRole("button", { name: "Dismiss" }).click();
  await expect.poll(async () => (await page.request.get(`/api/scripts/${id}`, { headers: BROWSER })).status()).toBe(404);

  await page.getByRole("navigation").getByRole("link", { name: "Audit", exact: true }).click();
  await page.getByRole("searchbox", { name: "Filter audit log" }).fill(name);
  const rows = page.getByRole("table", { name: "Audit log" }).locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.locator("td:nth-child(4)")).toHaveText(["Deleted", `Renamed to ${name} v2`, "Added"]);
  await rows.nth(1).getByRole("button", { name: "Details" }).click();
  await expect(page.getByText(`${name} → ${name} v2`, { exact: true })).toBeVisible();
  await rows.nth(0).getByRole("button", { name: "Details" }).click();
  await expect(rows.nth(1).getByLabel("Code changes")).toContainText("− echo logged"); // what was deleted is still here
});
