/** Signing in and out, wrong passwords, and roles, against the real API and its cookie. */

import { ADMIN, BROWSER, STAFF, expect, test, unique } from "./fixtures.js";

test.describe("signed out", () => {
  test.use({ as: null });

  test("a page sends you to Sign in; a wrong password is refused; the right one signs you in", async ({ page }) => {
    await page.goto("/#/scripts");
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("navigation").getByRole("link", { name: "Scripts" })).toBeHidden();

    await page.getByLabel(/^Username/).fill(unique("nobody").replace(/ /g, "-").toLowerCase());
    await page.getByLabel(/^Password/).fill("not the password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Wrong username or password");

    await page.getByLabel(/^Username/).fill(ADMIN.username);
    await page.getByLabel(/^Password/).fill(ADMIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    await page.getByRole("button", { name: `Account: ${ADMIN.username}` }).click();
    await expect(page.getByText(`${ADMIN.username} (admin)`)).toBeVisible();
  });

  test("the API refuses a cookie change without the browser header", async ({ page }) => {
    await page.request.post("/api/auth/login", { headers: BROWSER, data: ADMIN });
    const forged = await page.request.post("/api/scripts", { data: { name: "forged", command: "echo" } });
    expect(forged.status()).toBe(403);
  });
});

test("sign out ends the session", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("The API is healthy.")).toBeVisible();
  await page.getByRole("button", { name: `Account: ${ADMIN.username}` }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/#\/login$/);
  await page.goto("/#/scripts");
  await expect(page).toHaveURL(/#\/login$/);
  expect((await page.request.get("/api/auth/me")).status()).toBe(401);
});

test.describe("as staff", () => {
  test.use({ as: "staff" });

  test("staff are blocked from the Users page and its API", async ({ page }) => {
    await page.goto("/#/users");
    await expect(page.getByRole("alert")).toHaveText("Admins only");
    // Dimmed in its place, with the reason, not a link.
    await expect(page.getByRole("navigation").getByRole("link", { name: "Users" })).toHaveCount(0);
    await expect(page.getByRole("navigation").getByTitle("Users: Admins only")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("button", { name: `Account: ${STAFF.username}` })).toBeVisible();
    expect((await page.request.get("/api/users")).status()).toBe(403);
  });
});

test("an admin makes a personal token on Account, and it works until revoked", async ({ page, request }) => {
  const name = unique("e2e token");
  await page.goto("/#/account");
  await page.getByLabel(/^Token name/).fill(name);
  await page.getByRole("button", { name: "Create token" }).click();
  const token = (await page.locator(".app-secret").textContent()) ?? "";
  expect(token).toMatch(/^tok_/);

  // `request` has no cookie: only the token signs these calls in, as with script-runner-cli.
  const asToken = { Authorization: `Bearer ${token}` };
  expect((await request.get("/api/auth/me", { headers: asToken })).status()).toBe(200);

  await page.getByRole("row").filter({ hasText: name }).getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("revoked");
  expect((await request.get("/api/scripts", { headers: asToken })).status()).toBe(401);
});
