/** Notifications end to end: a script that starts failing tells the admins, with the unread count. */

import { BROWSER, expect, test, unique } from "./fixtures.js";

test("a failing script notifies the admin; opening it goes to the script and clears it", async ({ page }) => {
  const name = unique("E2E failing");
  const added = await page.request.post("/api/scripts", { headers: BROWSER, data: { name, command: "exit 3" } });
  expect(added.status()).toBe(201);
  const id = (await added.json()).id as number;
  expect((await page.request.post(`/api/scripts/${id}/run`, { headers: BROWSER })).status()).toBe(202);
  await expect.poll(async () => {
    const runs = await (await page.request.get(`/api/scripts/${id}/logs`)).json();
    return runs[0]?.exit_code;
  }).toBe(3);

  await page.goto("/#/notifications");
  const item = page.getByRole("listitem").filter({ hasText: `${name} failed` });
  await expect(item).toContainText("Exit code 3");
  await expect(page.getByRole("navigation").getByLabel(/\d+ unread/)).toBeVisible();

  await item.getByRole("link", { name: "Open" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.goto("/#/notifications");
  await expect(page.locator(".notification.unread").filter({ hasText: `${name} failed` })).toHaveCount(0);
});
