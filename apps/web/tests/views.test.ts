import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type AppControl, createApp } from "../src/shell/app.js";
import { accountView } from "../src/views/account.js";
import { auditView } from "../src/views/audit.js";
import { homeView } from "../src/views/home.js";
import { loginView } from "../src/views/login.js";
import { notFoundView } from "../src/views/not-found.js";
import { notificationsView } from "../src/views/notifications.js";
import { scriptView } from "../src/views/script.js";
import { scriptsView } from "../src/views/scripts.js";
import { settingsView } from "../src/views/settings.js";
import { usersView } from "../src/views/users.js";
import { flushPending } from "../src/shell/undo.js";
import { apiUrl, saveSessionToken, savedConnection, sessionToken } from "../src/api/api.js";
import { type FakeOptions, type FakeServer, PASSWORD, fakeServer } from "./fake-api.js";

const VIEWS = {
  home: homeView,
  scripts: scriptsView,
  script: scriptView,
  notifications: notificationsView,
  users: usersView,
  audit: auditView,
  account: accountView,
  settings: settingsView,
  login: loginView,
};

let root: HTMLElement;
let server: FakeServer;
let app: AppControl;

/** Navigate, and wait until the page for `hash` is the one on screen (after the app's own hashchange render). */
async function go(hash: string): Promise<void> {
  if (location.hash !== hash) {
    const changed = new Promise((resolve) => window.addEventListener("hashchange", resolve, { once: true }));
    location.hash = hash;
    await changed;
  }
  await app.show();
}

/** Wait until the view finishes whatever it started (a submit, a delete and navigate). */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  await app.show();
}

/** Start the app on a fresh fake server. */
function start(options: FakeOptions = {}): void {
  app?.dispose();
  server = fakeServer(options);
  app = createApp(root, { api: server.api, views: VIEWS, notFound: notFoundView });
}

/** Let pending requests and renders finish, without rendering again (that would clear messages). */
async function tick(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
}

/** Submit the form on screen (or the first one matching `selector`), then let it finish. */
async function submit(selector = "form"): Promise<void> {
  root.querySelector(selector)!.dispatchEvent(new Event("submit", { cancelable: true }));
  await tick();
}

const field = (name: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const button = (label: string): HTMLButtonElement =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label)!;
/** Fill the script form on screen; `code` switches it to inline code. */
function fillScript(values: { name: string; command?: string; code?: string; language?: string; schedule?: string }): void {
  field("name").value = values.name;
  if (values.code !== undefined) {
    const inline = root.querySelector<HTMLInputElement>("input[name=mode][value=inline]")!;
    inline.checked = true;
    inline.dispatchEvent(new Event("change"));
    root.querySelector<HTMLTextAreaElement>("textarea[name=code]")!.value = values.code;
  } else {
    field("command").value = values.command ?? "";
  }
  if (values.language) root.querySelector<HTMLSelectElement>("select[name=language]")!.value = values.language;
  if (values.schedule) field("schedule").value = values.schedule;
}
const visibleLinks = (): string[] =>
  [...root.querySelectorAll<HTMLAnchorElement>("nav a")].filter((a) => !a.hidden).map((a) => a.firstChild?.textContent ?? "");

afterEach(async () => {
  await flushPending();
  document.querySelector(".toasts")?.remove();
});

beforeEach(() => {
  localStorage.clear();
  root = document.createElement("div");
  document.body.replaceChildren(root);
  start();
});

afterEach(() => app.dispose());

describe("the app shell and views", () => {
  it("shows the health on Home and marks the nav link active", async () => {
    await go("#/");
    expect(root.querySelector("h1")?.textContent).toBe("Home");
    expect(root.textContent).toContain("The API is healthy.");
    expect(root.querySelector("nav a.active")?.textContent).toBe("Home");
  });

  it("adds a script, opens it, runs it, and deletes it after asking, with Undo", async () => {
    await go("#/scripts");
    expect(root.textContent).toContain("No scripts yet. Add one below.");
    expect(root.textContent).toContain("Not installed on the server: Ruby.");
    expect(root.querySelector<HTMLOptionElement>("select[name=language] option[value=ruby]")?.disabled).toBe(true);

    fillScript({ name: "Backup", command: "backup.sh", schedule: "0 2 * * *" });
    expect(root.querySelector<HTMLElement>("textarea[name=code]")!.parentElement!.hidden).toBe(true);
    await submit("form.script-form");
    await settle();
    expect(location.hash).toBe("#/scripts/1");
    expect(root.querySelector("h2")?.textContent).toBe("Backup");
    expect(root.textContent).toContain("backup.sh");
    expect(server.scripts[0]).toMatchObject({ command: "backup.sh", code: null, language: null, schedule: "0 2 * * *" });
    expect(root.textContent).toContain("It hasn't run yet.");

    button("Run now").click();
    await settle();
    const runs = [...root.querySelectorAll("table.data")].find((t) => t.querySelector("caption")?.textContent === "Runs")!;
    expect(runs.querySelector("tbody tr")?.textContent).toContain("OK");
    expect(runs.querySelector("pre")?.textContent).toBe("ran\n");

    const dialogButton = (label: string): HTMLButtonElement =>
      [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find((b) => b.textContent === label)!;
    const toastText = (): string => document.querySelector(".toasts")?.textContent ?? "";
    root.querySelector<HTMLButtonElement>("button.danger")!.click(); // asks first; Cancel keeps it
    expect(document.querySelector("dialog")?.textContent).toContain("Delete this script?");
    dialogButton("Cancel").click();
    await settle();
    expect(server.scripts).toHaveLength(1);

    root.querySelector<HTMLButtonElement>("button.danger")!.click();
    dialogButton("Delete").click();
    await settle();
    expect(location.hash).toBe("#/scripts");
    expect(root.querySelector("table.data a")).toBeNull(); // hidden while Undo is offered...
    expect(server.scripts).toHaveLength(1); // ...and not deleted yet
    expect(toastText()).toContain("Deleted “Backup”");

    [...document.querySelectorAll<HTMLButtonElement>(".toast button")].find((b) => b.textContent === "Undo")!.click();
    await settle();
    expect(root.querySelector("table.data a")?.textContent).toBe("Backup");
    expect(root.querySelector("table.data tbody")?.textContent).toContain("OK"); // its last run

    await go(root.querySelector<HTMLAnchorElement>("table.data a")!.getAttribute("href")!);
    root.querySelector<HTMLButtonElement>("button.danger")!.click();
    dialogButton("Delete").click();
    await settle();
    await flushPending(); // what the Undo window's end (or closing the page) does
    expect(server.scripts).toHaveLength(0);
  });

  it("adds inline code in a language, and shows the API's error when one is missing", async () => {
    await go("#/scripts");
    fillScript({ name: "Hello", code: "print('hi')" });
    await submit("form.script-form");
    const alert = root.querySelector<HTMLElement>("form [role=alert]");
    expect(alert?.hidden).toBe(false);
    expect(alert?.textContent).toBe("Inline code needs a language (only file paths can use their extension)");

    root.querySelector<HTMLSelectElement>("select[name=language]")!.value = "python";
    await submit("form.script-form");
    await settle();
    expect(server.scripts[0]).toMatchObject({ name: "Hello", command: "", code: "print('hi')", language: "python" });
    expect(root.textContent).toContain("Python");
  });

  it("shows an error box when a view throws, and Not found for unknown hashes", async () => {
    await go("#/scripts/999");
    expect(root.querySelector("[role=alert]")?.textContent).toBe("Script not found");
    await go("#/nowhere");
    expect(root.querySelector("h1")?.textContent).toBe("Not found");
  });

  it("saves the address on Settings without signing in, and later requests use it", async () => {
    start({ signedIn: null });
    saveSessionToken("ses_old");
    await go("#/settings");
    expect(location.hash).toBe("#/settings");
    field("url").value = "https://api.example.com/";
    await submit();

    expect(savedConnection()).toEqual({ url: "https://api.example.com" });
    expect(apiUrl()).toBe("https://api.example.com");
    expect(sessionToken()).toBe(""); // a session belongs to the old address
    expect(server.calls.at(-1)).toMatchObject({ url: "https://api.example.com/api/auth/status" });
    expect(root.querySelector("[role=status]")?.textContent).toBe("Connected.");
  });
});

describe("signing in", () => {
  it("sends a signed-out visitor to Sign in, refuses a wrong password, and signs in", async () => {
    start({ signedIn: null });
    await go("#/scripts");
    await settle();
    expect(location.hash).toBe("#/login");
    expect(root.querySelector("h1")?.textContent).toBe("Sign in");
    expect(visibleLinks()).toEqual(["Settings"]);

    field("username").value = "ada";
    field("password").value = "wrong password";
    await submit();
    expect(root.querySelector("[role=alert]")?.textContent).toBe("Wrong username or password");
    expect(field("password").value).toBe("");

    field("password").value = PASSWORD;
    await submit();
    await settle();
    expect(location.hash).toBe("#/");
    expect(root.querySelector("h1")?.textContent).toBe("Home");
    expect(root.querySelector(".account")?.textContent).toContain("ada (admin)");
    expect(visibleLinks()).toEqual(["Home", "Scripts", "Notifications", "Users", "Audit", "Account", "Settings"]);
    expect(server.calls.find((c) => c.url.endsWith("/api/auth/login"))).toMatchObject({ browser: true, auth: null });
  });

  it("says how to make the first admin when nobody can sign in", async () => {
    start({ signedIn: null, empty: true });
    await go("#/login");
    expect(root.textContent).toContain("script_runner users create-admin <username>");
  });

  it("signs out from the header", async () => {
    await go("#/");
    button("Sign out").click();
    await settle();
    await settle();
    expect(server.cookie).toBeNull();
    expect(location.hash).toBe("#/login");
    expect((root.querySelector(".account") as HTMLElement).hidden).toBe(true);
  });

  it("goes back to Sign in when the session ends while using a page", async () => {
    await go("#/scripts");
    server.cookie = null;
    await go("#/scripts/1");
    await settle();
    expect(location.hash).toBe("#/login");
  });

  it("uses a bearer token, not the cookie, for an API on another origin", async () => {
    start({ signedIn: null, baseUrl: () => "https://api.example.com" });
    await go("#/login");
    field("username").value = "sam";
    field("password").value = PASSWORD;
    await submit();
    await settle();
    expect(sessionToken()).toMatch(/^ses_sam_/);
    expect(server.calls.at(-1)?.auth).toBe(`Bearer ${sessionToken()}`);
    button("Sign out").click();
    await settle();
    expect(sessionToken()).toBe("");
  });
});

describe("history", () => {
  it("edits a script and shows who changed what on its page", async () => {
    await go("#/scripts");
    fillScript({ name: "Backup", command: "backup.sh" });
    await submit("form.script-form");
    await settle();
    const edit = [...root.querySelectorAll("details")].find((d) => d.querySelector("summary")?.textContent === "Edit")!;
    expect(edit.open).toBe(false); // the edit form waits behind "Edit"
    field("name").value = "  ";
    await submit("form.script-form");
    expect(root.querySelector("form.script-form [role=alert]")?.textContent).toBe("name must not be empty");

    field("name").value = "Nightly backup";
    await submit("form.script-form");
    await settle();
    expect(root.querySelector("h2")?.textContent).toBe("Nightly backup");
    const history = [...root.querySelectorAll<HTMLTableElement>("table.data")].find((t) => t.querySelector("caption")?.textContent === "History")!;
    const rows = [...history.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].slice(1).map((td) => td.textContent));
    expect(rows[0]).toEqual(["ada via web", "changed", "name: Backup → Nightly backup"]);
  });

  it("shows admins the whole log, newest first, and hides it from staff", async () => {
    await go("#/scripts");
    fillScript({ name: "<b>Bread</b>", command: "echo" });
    await submit("form.script-form");
    await settle();
    await go("#/audit");
    expect(visibleLinks()).toContain("Audit");
    const records = [...root.querySelectorAll("table.data tbody tr")].map((tr) => tr.querySelectorAll("td")[2]?.textContent);
    expect(records).toEqual(["script #1 <b>Bread</b>"]); // shown as text, never as HTML
    expect(root.querySelector("table.data b")).toBeNull();
    expect(root.textContent).toContain("name: — → <b>Bread</b>");

    start({ signedIn: "sam" });
    await go("#/audit");
    expect(visibleLinks()).not.toContain("Audit");
    expect(root.querySelector("[role=alert]")?.textContent).toBe("Admins only");
    expect(server.calls.some((c) => c.url.includes("/api/audit"))).toBe(false);
  });
});

describe("roles", () => {
  it("hides Users from staff and shows them Admins only there", async () => {
    start({ signedIn: "sam" });
    await go("#/users");
    expect(visibleLinks()).toEqual(["Home", "Scripts", "Notifications", "Account", "Settings"]);
    expect(root.querySelector("[role=alert]")?.textContent).toBe("Admins only");
    expect(server.calls.some((c) => c.url.includes("/api/users"))).toBe(false);
  });

  it("shows staff scripts and their runs, but no way to add, edit, run or delete them", async () => {
    start({ signedIn: "sam" });
    server.scripts.push({ id: 1, name: "Backup", command: "backup.sh", code: null, language: null, schedule: null, enabled: true, env: "",
      created_at: "2026-12-09T12:00:00Z", updated_at: "2026-12-09T12:00:00Z", next_run: null, last_run: null });
    await go("#/scripts");
    expect(root.querySelector("table.data a")?.textContent).toBe("Backup");
    expect(root.querySelector("form.script-form")).toBeNull();
    await go("#/scripts/1");
    expect(root.querySelector("h2")?.textContent).toBe("Backup");
    expect(root.querySelector("form.script-form")).toBeNull();
    expect(root.querySelector("button.danger")).toBeNull();
    expect([...root.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Run now");
  });

  it("lets an admin add, promote and deactivate users", async () => {
    await go("#/users");
    field("username").value = "Dana";
    field("password").value = PASSWORD;
    await submit("form");
    expect(root.querySelector('[data-user="dana"]')?.textContent).toContain("staff");

    root.querySelector<HTMLElement>('[data-user="dana"]')!.querySelector<HTMLButtonElement>("button")!.click();
    await settle();
    expect(server.users.find((u) => u.username === "dana")?.role).toBe("admin");

    [...root.querySelector('[data-user="sam"]')!.querySelectorAll("button")].find((b) => b.textContent === "Deactivate")!.click();
    await settle();
    expect(root.querySelector('[data-user="sam"]')?.textContent).toContain("deactivated");

    field("username").value = "dana";
    field("password").value = PASSWORD;
    await submit("form");
    expect(root.querySelector("[role=alert]")?.textContent).toBe("username 'dana' is taken");
  });
});

describe("account", () => {
  it("makes a token, shows it once, and revokes it", async () => {
    await go("#/account");
    expect(root.textContent).toContain("No tokens yet.");
    field("token-name").value = "laptop";
    await submit("form.row");
    expect(root.querySelector(".secret")?.textContent).toBe("tok_fake0");
    expect(root.querySelector(".tokens")?.textContent).toContain("tok_fake0…");

    await go("#/");
    await go("#/account");
    expect(root.querySelector(".secret")).toBeNull();
    button("Revoke").click();
    await settle();
    expect(root.querySelector(".tokens")?.textContent).toContain("revoked");
  });

  it("checks the new password twice and reports the API's answer", async () => {
    await go("#/account");
    field("current").value = PASSWORD;
    field("new").value = "a brand new password";
    field("again").value = "something else";
    await submit("form.password");
    const status = (): string | null | undefined => root.querySelector("form.password [role=status]")?.textContent;
    expect(status()).toBe("The new passwords differ.");
    field("again").value = "a brand new password";
    await submit("form.password");
    expect(status()).toContain("Password changed.");
    expect(server.users[0]?.password).toBe("a brand new password");
  });

  it("switches the theme on Settings at once, and shows the saved choice next time", async () => {
    const radio = (value: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[name=theme][value=${value}]`)!;
    await go("#/settings");
    expect(root.querySelector("fieldset legend")?.textContent).toBe("Theme");
    expect([...root.querySelectorAll<HTMLInputElement>("input[name=theme]")].map((r) => r.parentElement?.textContent)).toEqual(["System", "Light", "Dark"]);
    expect(radio("system").checked).toBe(true);

    radio("dark").checked = true;
    radio("dark").dispatchEvent(new Event("change"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await go("#/");
    await go("#/settings");
    expect(radio("dark").checked).toBe(true);

    radio("system").checked = true;
    radio("system").dispatchEvent(new Event("change"));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(localStorage.getItem("script_runner.theme")).toBeNull();
  });
});

describe("notifications", () => {
  it("tells the admins when a script starts failing, and staff not at all", async () => {
    await go("#/scripts");
    fillScript({ name: "Flaky", command: "sh -c 'exit 1'" });
    await submit("form.script-form");
    await settle();
    expect(root.querySelector<HTMLElement>(".badge")!.hidden).toBe(true);
    button("Run now").click();
    await settle();
    button("Run now").click(); // failing again doesn't notify again
    await settle();

    app.dispose();
    app = createApp(root, { api: server.api, views: VIEWS, notFound: notFoundView });
    await go("#/");
    const badge = root.querySelector<HTMLElement>(".badge")!;
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe("1");
    expect(badge.getAttribute("aria-label")).toBe("1 unread");

    await go("#/notifications");
    const item = root.querySelector<HTMLElement>(".notification.unread")!;
    expect(item.textContent).toContain("Flaky failed");
    expect(item.textContent).toContain("Exit code 1");
    button("Mark all read").click();
    await settle();
    expect(root.querySelector(".notification.unread")).toBeNull();
    expect(root.querySelector<HTMLElement>(".badge")!.hidden).toBe(true);

    app.dispose();
    server.cookie = "sam";
    app = createApp(root, { api: server.api, views: VIEWS, notFound: notFoundView });
    await go("#/");
    expect(root.querySelector<HTMLElement>(".badge")!.hidden).toBe(true);
  });

  it("opening a notification marks it read and goes to its page", async () => {
    server.notifications.push({
      id: 1, userId: 1, kind: "test", title: "Look", body: "", link: "#/scripts", created_at: "2026-12-09T12:00:00Z",
      read_at: null, deliveries: [{ channel: "email", status: "failed", attempts: 5, last_error: "SMTP down", sent_at: null }],
    });
    await go("#/notifications");
    expect(root.textContent).toContain("email: failed (SMTP down)");
    root.querySelector<HTMLAnchorElement>(".notification a")!.click();
    await settle();
    expect(location.hash).toBe("#/scripts");
    expect(server.notifications[0]?.read_at).not.toBeNull();
  });

  it("saves channel preferences on Account and says what the server can't send", async () => {
    await go("#/account");
    expect(root.textContent).toContain("Push isn't set up on this server yet");
    expect(root.textContent).not.toContain("Email isn't set up");
    field("email-on").checked = true;
    await submit("form.prefs");
    expect(root.querySelector("form.prefs [role=status]")?.textContent).toBe("email needs an address");
    field("email-address").value = "ada@example.com";
    await submit("form.prefs");
    expect(root.querySelector("form.prefs [role=status]")?.textContent).toBe("Saved.");
    expect(server.preferences.get(1)).toMatchObject({ email: true, email_address: "ada@example.com" });
  });
});
