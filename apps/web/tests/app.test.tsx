/** The app against the in-memory API: the frame, signing in, roles, commands, and every page's main path. */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apiUrl, saveSessionToken, savedConnection, sessionToken } from "../src/api/api.js";
import type { Script } from "../src/api/scripts-api.js";
import { App } from "../src/shell/App.js";
import { flushPending } from "../src/shell/undo.js";
import { type FakeOptions, type FakeServer, PASSWORD, fakeServer } from "./fake-api.js";

let server: FakeServer;

/** Open the app at `hash` on a fresh fake server (an admin, ada, is signed in unless `signedIn` says otherwise). */
function open(hash: string, options: FakeOptions = {}, prepare: (server: FakeServer) => void = () => undefined): void {
  server = fakeServer(options);
  prepare(server);
  location.hash = hash;
  render(<App api={server.api} />);
}
const go = (hash: string) => act(async () => {
  const changed = new Promise((resolve) => window.addEventListener("hashchange", resolve, { once: true }));
  location.hash = hash;
  await changed;
});
const field = (label: string | RegExp) => screen.findByLabelText<HTMLInputElement>(label);
const type = async (label: string | RegExp, value: string): Promise<void> => void fireEvent.change(await field(label), { target: { value } });
const press = async (name: string | RegExp, where: ReturnType<typeof within> = screen as unknown as ReturnType<typeof within>): Promise<void> =>
  void fireEvent.click(await where.findByRole("button", { name }));
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const table = async (name: string): Promise<HTMLElement> => screen.findByRole("table", { name });
const nav = () => within(screen.getByRole("navigation"));
/** Press a button in the dialog that is open. */
const answer = async (name: string): Promise<void> => press(name, within(await screen.findByRole("dialog")));
const key = (name: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.body, { key: name, ...init });

/** Fill the New script form and send it. */
async function addScript(values: { name: string; code: string; language?: string | null; schedule?: string }): Promise<void> {
  await press("New script");
  await type(/^Name/, values.name);
  fireEvent.click(await field("Type code"));
  await type("Code", values.code);
  if (values.language !== null) await type("Language", values.language ?? "bash");
  if (values.schedule) {
    await type("Schedule", "custom");
    await type(/^Cron/, values.schedule);
  }
  await press("Add script");
}

beforeEach(() => localStorage.clear());
afterEach(async () => {
  await act(() => flushPending());
  cleanup();
});

describe("the frame", () => {
  it("shows the health on Home and marks its link as the current page", async () => {
    open("#/");
    expect(await screen.findByText("The API is healthy.")).toBeTruthy();
    expect(await heading("Home")).toBeTruthy();
    expect(document.title).toBe("Home · Script Runner");
    expect(nav().getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe("page");
    expect(nav().getByRole("link", { name: "Scripts" }).getAttribute("aria-current")).toBeNull();
  });

  it("shows an error when a page can't load, and Not found for unknown hashes", async () => {
    open("#/scripts/999");
    expect((await screen.findByRole("alert")).textContent).toContain("Script not found");
    await go("#/nowhere");
    expect(await heading("Not found")).toBeTruthy();
  });

  it("offers to try again when the API can't say who is signed in", async () => {
    server = fakeServer();
    const request = server.api.request.bind(server.api);
    let down = true;
    server.api.request = ((path: string, init?: object) => (down ? Promise.reject(new Error("API down")) : request(path, init))) as typeof server.api.request;
    location.hash = "#/scripts";
    render(<App api={server.api} />);
    expect((await screen.findByRole("alert")).textContent).toContain("API down");
    expect(location.hash).toBe("#/scripts"); // not sent to sign in: it may well be signed in
    down = false;
    await press("Try again");
    expect(await heading("Scripts")).toBeTruthy();
  });
});

describe("signing in", () => {
  it("sends a signed-out visitor to Sign in, refuses a wrong password, and signs in", async () => {
    open("#/scripts", { signedIn: null });
    expect(await heading("Sign in")).toBeTruthy();
    expect(location.hash).toBe("#/login");
    expect(screen.queryByRole("navigation")).toBeNull();

    await type(/^Username/, "ada");
    await type(/^Password/, "wrong password");
    await press("Sign in");
    expect((await screen.findByRole("alert")).textContent).toBe("Wrong username or password");

    await type(/^Password/, PASSWORD);
    await press("Sign in");
    expect(await heading("Home")).toBeTruthy();
    expect(location.hash).toBe("#/");
    expect(screen.getByRole("button", { name: "Account: ada" })).toBeTruthy();
    expect(server.calls.find((c) => c.url.endsWith("/api/auth/login"))).toMatchObject({ browser: true, auth: null });
  });

  it("says how to make the first admin when nobody can sign in", async () => {
    open("#/login", { signedIn: null, empty: true });
    expect(await screen.findByText("script_runner users create-admin <username>")).toBeTruthy();
  });

  it("signs out from the account menu", async () => {
    open("#/");
    await press("Account: ada");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(await heading("Sign in")).toBeTruthy();
    expect(server.cookie).toBeNull();
    expect(location.hash).toBe("#/login");
  });

  it("goes back to Sign in when the session ends while using a page", async () => {
    open("#/scripts");
    await table("Scripts");
    server.cookie = null;
    await go("#/scripts/1");
    expect(await heading("Sign in")).toBeTruthy();
    expect(location.hash).toBe("#/login");
  });

  it("uses a bearer token, not the cookie, for an API on another origin", async () => {
    open("#/login", { signedIn: null, baseUrl: () => "https://api.example.com" });
    await type(/^Username/, "sam");
    await type(/^Password/, PASSWORD);
    await press("Sign in");
    await heading("Home");
    expect(sessionToken()).toMatch(/^ses_sam_/);
    expect(server.calls.at(-1)?.auth).toBe(`Bearer ${sessionToken()}`);
    await press("Account: sam");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await heading("Sign in");
    expect(sessionToken()).toBe("");
  });
});

describe("scripts", () => {
  it("adds a script, opens it, runs it, and deletes it after asking, with Undo", async () => {
    open("#/scripts");
    expect(await screen.findByText("No scripts yet. Add one with New script.")).toBeTruthy();
    expect(screen.getByText("Not installed on the server: Ruby.")).toBeTruthy();
    await press("New script");
    expect(screen.getByRole<HTMLOptionElement>("option", { name: "Ruby (not installed)" }).disabled).toBe(true);
    expect(screen.getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual(["Upload a file", "Type code"]);
    expect(screen.queryByLabelText("Code")).toBeNull(); // a file is the default source: its code shows once it's loaded
    await type(/^Name/, "Never mind");
    await press("Cancel");
    await press("New script"); // at once, while the dialog is still closing
    expect((await field(/^Name/)).value).toBe("");
    await press("Cancel");

    await addScript({ name: "Backup", code: "backup.sh", schedule: "0 2 * * *" });
    expect(await heading("Backup")).toBeTruthy();
    expect(location.hash).toBe("#/scripts/1");
    expect(server.scripts[0]).toMatchObject({ command: "", code: "backup.sh", language: "bash", schedule: "0 2 * * *" });
    expect(await screen.findByText("It hasn't run yet.")).toBeTruthy();

    await press("Run now");
    const runs = within(await table("Runs"));
    expect(await runs.findByText("OK")).toBeTruthy();
    expect((await runs.findByText("ran")).closest("pre")).toBeTruthy(); // a run started here opens its own output
    await press("Output", runs);
    expect(runs.queryByText("ran")).toBeNull();

    await press("Delete"); // asks first; Cancel keeps it
    await answer("Cancel");
    expect(server.scripts).toHaveLength(1);
    await press("Delete");
    await answer("Delete");
    expect(await heading("Scripts")).toBeTruthy();
    expect(await screen.findByText("No scripts yet. Add one with New script.")).toBeTruthy(); // hidden while Undo is offered...
    expect(server.scripts).toHaveLength(1); // ...and not deleted yet

    await press("Undo");
    const back = await screen.findByRole("link", { name: "Backup" });
    expect(back.closest("tr")?.textContent).toContain("OK"); // its last run
    await go(back.getAttribute("href")!);
    await press("Delete");
    await answer("Delete");
    await heading("Scripts");
    await act(() => flushPending()); // what the Undo window's end (or closing the page) does
    expect(server.scripts).toHaveLength(0);
  });

  it("adds typed code in a language, and asks for the file, the code or the language when one is missing", async () => {
    open("#/scripts");
    await press("New script");
    await type(/^Name/, "Hello");
    const refused = async (text: string): Promise<void> => {
      await press("Add script");
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(text));
    };
    await refused("Choose a file first, or type the code instead.");
    fireEvent.click(await field("Type code"));
    await refused("Type the code to run.");
    await type("Code", "print('hi')");
    await refused("Choose the code's language.");
    expect(server.scripts).toHaveLength(0);
    await type("Language", "python");
    await press("Add script");
    await heading("Hello");
    expect(server.scripts[0]).toMatchObject({ name: "Hello", command: "", code: "print('hi')", language: "python" });
    expect(screen.getByText("Inline (1 line)")).toBeTruthy();
  });

  const drop = async (file: File) => fireEvent.drop(await screen.findByRole("button", { name: /^Drop a script file here/ }), { dataTransfer: { files: [file], types: ["Files"] } });

  it("loads an uploaded file into the form to check, change and save", async () => {
    open("#/scripts");
    await press("New script");
    await drop(new File(["import os\r\nprint('hi')\r\n"], "daily-report.py"));
    expect((await screen.findByText(/^Loaded daily-report.py/)).textContent).toContain("Check it, then save.");
    expect((await field(/^Name/)).value).toBe("Daily report");
    expect((await field("Language")).value).toBe("python");
    expect((await field("Code")).value).toBe("import os\nprint('hi')\n");
    await type("Code", "print('changed')");
    await press("Add script");
    await heading("Daily report");
    expect(server.scripts[0]).toMatchObject({ name: "Daily report", command: "", code: "print('changed')", language: "python" });
  });

  it("keeps the name someone typed, undoes an upload, and refuses a file that can't be a script", async () => {
    open("#/scripts");
    await press("New script");
    await type(/^Name/, "Mine");
    fireEvent.click(await field("Type code"));
    await type("Code", "echo typed");
    fireEvent.click(await field("Upload a file"));
    await drop(new File(["puts 1"], "tool.rb"));
    expect((await screen.findByText(/^Loaded tool.rb/)).textContent).toContain("Ruby isn't installed on the server");
    expect((await field(/^Name/)).value).toBe("Mine");
    await press("Undo");
    expect((await field("Code")).value).toBe("echo typed");
    expect((await field("Language")).value).toBe("auto");

    await drop(new File([new Uint8Array([0x89, 0x50, 0, 1])], "photo.png"));
    expect(await screen.findByText("photo.png isn't a text file, so it can't run as a script.")).toBeTruthy();
    expect((await field("Code")).value).toBe("echo typed");
  });

  it("takes a file dropped anywhere on the form, even while typing code", async () => {
    open("#/scripts");
    await press("New script");
    fireEvent.click(await field("Type code"));
    fireEvent.drop(await field("Code"), { dataTransfer: { files: [new File(["echo hi"], "notes.txt")], types: ["Files"] } });
    expect((await screen.findByText(/^Loaded notes.txt/)).textContent).toContain("Choose its language");
    expect((await field("Code")).value).toBe("echo hi");
  });

  it("still edits a script that runs a command, and can turn it into code", async () => {
    open("#/scripts/1", {}, (s) => s.scripts.push({ id: 1, name: "Old", command: "old.sh --all", code: null, language: null, schedule: null, enabled: true, env: "",
      created_at: "2026-12-09T12:00:00Z", updated_at: "2026-12-09T12:00:00Z", next_run: null, last_run: null }));
    await heading("Old");
    await press("Edit");
    expect((await field("Command or file path")).value).toBe("old.sh --all");
    await type(/^Name/, "Renamed");
    await press("Save");
    await heading("Renamed");
    expect(server.scripts[0]).toMatchObject({ command: "old.sh --all", code: null, language: null });

    await press("Edit");
    fireEvent.click(await field("Type code"));
    await type("Code", "echo new");
    await type("Language", "bash");
    await press("Save");
    await waitFor(() => expect(server.scripts[0]).toMatchObject({ command: "", code: "echo new", language: "bash" }));
  });

  it("edits a script and shows who changed what on its page", async () => {
    open("#/scripts");
    await addScript({ name: "Backup", code: "backup.sh" });
    await heading("Backup");
    expect(screen.queryByLabelText(/^Name/)).toBeNull(); // the edit form waits behind "Edit"
    await press("Edit");
    await type(/^Name/, "  ");
    await press("Save");
    expect((await screen.findByRole("alert")).textContent).toBe("name must not be empty");
    await type(/^Name/, "Nightly backup");
    await press("Save");
    expect(await heading("Nightly backup")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("tab", { name: "History" }));
    const history = within(await table("History"));
    const change = await history.findByText("Renamed to Nightly backup");
    expect([...change.closest("tr")!.querySelectorAll("td")].slice(1, 3).map((td) => td.textContent)).toEqual(["ada", "Renamed to Nightly backup"]);
    expect(history.queryByText("Backup → Nightly backup")).toBeNull(); // in Details
    await press("Details", within(change.closest("tr")!));
    expect(history.getByText("Backup → Nightly backup")).toBeTruthy();
    expect(history.getByText(/ada via web$/)).toBeTruthy();
  });

  const withVariables = (s: FakeServer) => s.scripts.push({ id: 1, name: "Merge", command: "", code: "x", language: "python", schedule: null, enabled: true, env: "# mine\nGITHUB_TOKEN=\nREPOS=*",
    created_at: "2026-12-09T12:00:00Z", updated_at: "2026-12-09T12:00:00Z", next_run: null, last_run: null });

  it("changes a script's variables on their own tab, and won't run with unsaved ones", async () => {
    open("#/scripts/1", {}, withVariables);
    await heading("Merge");
    expect(screen.getByText("1 set, 1 empty")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Variables" }));
    expect((await field("Value of GITHUB_TOKEN")).type).toBe("password");
    expect((await field("Value of REPOS")).type).toBe("text");
    const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save variables" });
    expect(saveButton().disabled).toBe(true);
    await type("Value of GITHUB_TOKEN", "abc");
    await press("Add variable");
    await type("Name of new variable", "REPOS");
    await press("Save variables");
    expect((await screen.findByRole("alert")).textContent).toBe("REPOS is there twice.");
    fireEvent.change(screen.getAllByLabelText("Name of REPOS")[1]!, { target: { value: "MERGE" } });
    await type("Value of MERGE", "yes");

    fireEvent.click(screen.getByRole("tab", { name: "History" })); // another tab keeps the edits
    await press("Run now");
    expect((await field("Value of GITHUB_TOKEN")).value).toBe("abc"); // brought back here instead of running
    expect(server.runs).toHaveLength(0);
    await press("Save variables");
    expect(await screen.findByText("3 set")).toBeTruthy();
    expect(server.scripts[0]!.env).toBe("# mine\nGITHUB_TOKEN=abc\nREPOS=*\nMERGE=yes");
    await waitFor(() => expect(saveButton().disabled).toBe(true));

    await press("Remove MERGE");
    await press("Discard changes");
    expect((await field("Value of MERGE")).value).toBe("yes");
    await press("Edit"); // leaves the variables alone
    fireEvent.change(within(await screen.findByRole("dialog")).getByLabelText(/^Name/), { target: { value: "Merge PRs" } });
    await press("Save");
    await heading("Merge PRs");
    expect(server.scripts[0]!.env).toContain("GITHUB_TOKEN=abc");
  });

  it("shows a run's progress and what it has printed so far, then its result", async () => {
    open("#/scripts/1", {}, (s) => {
      withVariables(s);
      s.runs.push({ id: 1, script_id: 1, trigger: "schedule", started_at: new Date(Date.now() - 65_000).toISOString(), finished_at: null, exit_code: null, stdout: "[progress] 3/22 winston\nhello\n", stderr: "" });
    });
    const runs = within(await table("Runs"));
    const bar = await runs.findByRole("progressbar");
    expect([bar.getAttribute("aria-valuenow"), bar.getAttribute("aria-valuemax")]).toEqual(["3", "22"]);
    expect(runs.getByText(/^1 min \d+ s$/)).toBeTruthy(); // so far
    await press("Output", runs);
    expect(runs.getByText("winston")).toBeTruthy();
    expect(runs.getByText("3 of 22")).toBeTruthy();
    expect(runs.getByText("hello").closest("pre")?.textContent).not.toContain("[progress]");

    Object.assign(server.runs[0]!, { stdout: "just text\n" }); // no progress lines: a bar that only says it is busy
    await press("Refresh runs");
    expect(await runs.findByText(/have the script print lines like/)).toBeTruthy();
    expect(runs.getAllByRole("progressbar").every((b) => !b.hasAttribute("aria-valuenow"))).toBe(true);

    Object.assign(server.runs[0]!, { finished_at: new Date().toISOString(), exit_code: 0, stdout: "[progress] 22/22\nall done\n" });
    await press("Refresh runs");
    expect(await runs.findByText("OK")).toBeTruthy();
    expect(runs.getByText("all done")).toBeTruthy();
    expect(runs.queryByRole("progressbar")).toBeNull();
  });

  it("shows a code change as a count, and its lines in Details", async () => {
    open("#/scripts/1", {}, (s) => {
      withVariables(s);
      s.audit.push({ id: 1, at: "2026-12-09T12:00:00Z", actor_id: 1, actor_name: "ada", via: "web", entity: "script", entity_id: "1", action: "changed", label: "Merge", changes: { code: { old: "one\ntwo\n", new: "one\n<b>2</b>\nthree\n" } } });
    });
    await heading("Merge");
    fireEvent.click(screen.getByRole("tab", { name: "History" }));
    const history = within(await table("History"));
    expect(await history.findByText("Code +2 −1")).toBeTruthy();
    expect(history.queryByText(/three/)).toBeNull();
    await press("Details", history);
    expect(history.getByLabelText("Code changes").textContent).toBe("  one\n− two\n+ <b>2</b>\n+ three\n");
  });

  it("shows staff the variables' names only", async () => {
    open("#/scripts/1", { signedIn: "sam" }, withVariables);
    await heading("Merge");
    fireEvent.click(screen.getByRole("tab", { name: "Variables" }));
    expect((await screen.findByText("GITHUB_TOKEN")).closest("li")?.textContent).toBe("GITHUB_TOKEN (empty)");
    for (const name of ["Add variable", "Save variables"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("shows staff scripts and their runs, but no way to add, edit, run or delete them", async () => {
    open("#/scripts", { signedIn: "sam" }, (s) => s.scripts.push({ id: 1, name: "Backup", command: "backup.sh", code: null, language: null, schedule: null, enabled: true, env: "",
      created_at: "2026-12-09T12:00:00Z", updated_at: "2026-12-09T12:00:00Z", next_run: null, last_run: null }));
    expect(await screen.findByRole("link", { name: "Backup" })).toBeTruthy();
    for (const name of ["New script", "Run Backup"]) expect(screen.queryByRole("button", { name })).toBeNull();
    await go("#/scripts/1");
    await heading("Backup");
    for (const name of ["Run now", "Edit", "Delete"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getByRole("button", { name: "Refresh runs" })).toBeTruthy();
  });
});

describe("the audit log and users", () => {
  it("shows admins the whole log as text, and tells staff it is for admins only", async () => {
    open("#/scripts");
    await addScript({ name: "<b>Bread</b>", code: "echo" });
    await heading("<b>Bread</b>");
    await go("#/audit");
    const log = await table("Audit log");
    expect(await within(log).findByText("script #1")).toBeTruthy();
    expect(within(log).getByText("<b>Bread</b>")).toBeTruthy();
    expect(log.querySelector("b")).toBeNull(); // shown as text, never as HTML

    cleanup();
    open("#/audit", { signedIn: "sam" });
    expect((await screen.findByRole("alert")).textContent).toBe("Admins only");
    expect(server.calls.some((c) => c.url.includes("/api/audit"))).toBe(false);
  });

  it("dims Users and Audit for staff, in their usual place", async () => {
    open("#/users", { signedIn: "sam" });
    expect((await screen.findByRole("alert")).textContent).toBe("Admins only");
    expect(server.calls.some((c) => c.url.includes("/api/users"))).toBe(false);
    expect(nav().getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "Scripts", "Notifications"]);
    expect(nav().getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-disabled")])).toEqual([["Users", "true"], ["Audit", "true"]]);
  });

  it("lets an admin add, promote and deactivate users", async () => {
    open("#/users");
    const row = async (name: string) => within((await within(await screen.findByRole("table")).findByText(name)).closest("tr")!);
    const add = async (): Promise<void> => {
      await press("Add user");
      await type(/^Username/, "Dana");
      await type(/^Password/, PASSWORD);
      await answer("Add");
    };
    await add();
    await press("Make admin", await row("dana"));
    await waitFor(() => expect(server.users.find((u) => u.username === "dana")?.role).toBe("admin"));

    await press("Deactivate", await row("sam"));
    await answer("Deactivate");
    expect(await (await row("sam")).findByText("deactivated")).toBeTruthy();

    await add();
    expect(within(await screen.findByRole("dialog")).getByRole("alert").textContent).toBe("username 'Dana' is taken");
  });
});

describe("account and settings", () => {
  it("makes a token, shows it once, and revokes it after asking", async () => {
    open("#/account");
    const tokens = within(await screen.findByRole("table"));
    expect(await tokens.findByText("No tokens yet.")).toBeTruthy();
    await type(/^Token name/, "laptop");
    await press("Create token");
    expect(await screen.findByText("tok_fake0")).toBeTruthy();
    expect(await tokens.findByText("tok_fake0…")).toBeTruthy();

    await go("#/");
    await go("#/account");
    const again = within(await screen.findByRole("table"));
    await again.findByText("tok_fake0…");
    expect(screen.queryByText("tok_fake0")).toBeNull();
    await press("Revoke", again);
    await answer("Revoke");
    expect(await again.findByText(/^revoked/)).toBeTruthy();
  });

  it("checks the new password twice and reports the API's answer", async () => {
    open("#/account");
    await type(/^Current password/, PASSWORD);
    await type(/^New password\*/, "a brand new password");
    await type(/^New password again/, "something else");
    await press("Change password");
    expect((await screen.findByRole("alert")).textContent).toBe("The new passwords differ.");
    await type(/^New password again/, "a brand new password");
    await press("Change password");
    expect(await screen.findByText(/^Password changed\./)).toBeTruthy();
    expect(server.users[0]?.password).toBe("a brand new password");
  });

  it("saves notification channels and says what the server can't send", async () => {
    open("#/account");
    expect(await screen.findByText(/^Push isn't set up on this server yet/)).toBeTruthy();
    expect(screen.queryByText(/^Email isn't set up/)).toBeNull();
    fireEvent.click(await field("By email"));
    await press("Save");
    expect((await screen.findByRole("alert")).textContent).toBe("email needs an address");
    await type("Email address", "ada@example.com");
    await press("Save");
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(server.preferences.get(1)).toMatchObject({ email: true, email_address: "ada@example.com" });
  });

  it("saves the address on Settings without signing in, and later requests use it", async () => {
    saveSessionToken("ses_old");
    open("#/settings", { signedIn: null });
    await type("API address", "https://api.example.com/");
    expect(location.hash).toBe("#/settings");
    await press("Save and test");
    expect(await screen.findByText("Connected.")).toBeTruthy();
    expect(savedConnection()).toEqual({ url: "https://api.example.com" });
    expect(apiUrl()).toBe("https://api.example.com");
    expect(sessionToken()).toBe(""); // a session belongs to the old address
    expect(server.calls.at(-1)).toMatchObject({ url: "https://api.example.com/api/auth/status" });
  });

  it("switches the theme at once, and shows the saved choice next time", async () => {
    open("#/settings");
    const radio = (name: string) => screen.findByRole<HTMLInputElement>("radio", { name });
    expect((await radio("System")).checked).toBe(true);
    fireEvent.click(await radio("Dark"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await go("#/");
    await go("#/settings");
    expect((await radio("Dark")).checked).toBe(true);
    fireEvent.click(await radio("System"));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(localStorage.getItem("script_runner.theme")).toBeNull();
  });
});

describe("the overview and live updates", () => {
  const at = "2026-12-09T12:00:00Z";
  const script = (id: number, name: string, more: Partial<Script> = {}): Script => ({
    id, name, command: "x.sh", code: null, language: null, schedule: null, enabled: true, env: "", created_at: at, updated_at: at, next_run: null, last_run: null, ...more,
  });

  it("Home counts the scripts, and lists the ones that failed and the ones that run next, soonest first", async () => {
    open("#/", {}, (s) => s.scripts.push(
      script(1, "Broken", { last_run: { id: 1, started_at: at, finished_at: at, exit_code: 3 } }),
      script(2, "Later", { schedule: "0 2 * * *", next_run: "2027-01-02T08:00:00Z" }),
      script(3, "Sooner", { schedule: "*/7 * * * *", next_run: "2027-01-01T08:00:00Z" }),
      script(4, "Busy", { last_run: { id: 2, started_at: at, finished_at: null, exit_code: null } }),
    ));
    await screen.findByText("Needs attention");
    const links = screen.getAllByRole("link").map((a) => a.textContent).filter((name) => ["Broken", "Later", "Sooner", "Busy"].includes(name ?? ""));
    expect(links).toEqual(["Broken", "Sooner", "Later"]);
    expect(screen.getByText("Exit 3")).toBeTruthy();
    expect(screen.getByText("*/7 * * * *")).toBeTruthy(); // an unusual schedule stays cron
    expect(screen.getByText(/^Every day at 2:00/)).toBeTruthy();
    for (const [label, count] of [["Scripts", "4"], ["Scheduled", "2"], ["Running now", "1"], ["Last run failed", "1"]]) {
      const tile = screen.getAllByText(label!).find((e) => !e.closest("nav"))!;
      expect(tile.closest(".app-stats > *")!.textContent).toBe(`${label}${count}`);
    }
  });

  it("runs a script from its row in the list, and shows the result there", async () => {
    open("#/scripts", {}, (s) => s.scripts.push(script(1, "Backup")));
    const row = (await screen.findByRole("link", { name: "Backup" })).closest("tr")!;
    expect(row.textContent).toContain("Never");
    await press("Run Backup");
    await waitFor(() => expect(screen.getByRole("link", { name: "Backup" }).closest("tr")!.textContent).toContain("OK"));
    expect(server.runs).toHaveLength(1);
    expect(location.hash).toBe("#/scripts");
  });

  it("builds a schedule from choices, and leaves an unusual one alone when editing", async () => {
    open("#/scripts");
    await press("New script");
    await type(/^Name/, "Report");
    fireEvent.click(await field("Type code"));
    await type("Code", "echo");
    await type("Language", "bash");
    expect(screen.queryByLabelText(/^Enabled/)).toBeNull(); // nothing to pause without a schedule
    await type("Schedule", "weekly");
    await type("Day", "5");
    await type(/^Time/, "17:30");
    await press("Add script");
    await heading("Report");
    expect(server.scripts[0]!.schedule).toBe("30 17 * * 5");

    server.scripts[0]!.schedule = "0 0-6/2 * * *";
    await go("#/scripts");
    await go("#/scripts/1");
    await heading("Report");
    await press("Edit");
    expect((await field("Schedule")).value).toBe("custom");
    await type(/^Name/, "Report 2");
    await press("Save");
    await heading("Report 2");
    expect(server.scripts[0]!.schedule).toBe("0 0-6/2 * * *");
  });
});

describe("notifications", () => {
  it("tells the admins when a script starts failing, with the count, and staff not at all", async () => {
    open("#/scripts");
    await addScript({ name: "Flaky", code: "exit 1" });
    await heading("Flaky");
    await press("Run now");
    await within(await table("Runs")).findByText("Exit 1");
    await press("Run now"); // failing again doesn't notify again
    await waitFor(() => expect(server.runs).toHaveLength(2));
    await go("#/notifications");
    expect((await nav().findByLabelText("1 unread")).textContent).toBe("1");
    const item = within(await screen.findByRole("listitem"));
    expect(item.getByText("Flaky failed")).toBeTruthy();
    expect(item.getByText("Exit code 1")).toBeTruthy();
    await press("Mark all read");
    await waitFor(() => expect(document.querySelector(".notification.unread")).toBeNull());
    await waitFor(() => expect(nav().queryByLabelText(/unread/)).toBeNull());

    cleanup();
    server.cookie = "sam";
    render(<App api={server.api} />);
    expect(await screen.findByText("Nothing yet")).toBeTruthy();
  });

  it("opening one marks it read and goes to its page", async () => {
    open("#/notifications", {}, (s) => s.notifications.push({
      id: 1, userId: 1, kind: "test", title: "Look", body: "", link: "#/scripts", created_at: "2026-12-09T12:00:00Z",
      read_at: null, deliveries: [{ channel: "email", status: "failed", attempts: 5, last_error: "SMTP down", sent_at: null }],
    }));
    expect(await screen.findByText("email: failed (SMTP down)")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Open" }));
    expect(await heading("Scripts")).toBeTruthy();
    expect(server.notifications[0]?.read_at).not.toBeNull();
  });
});

describe("commands", () => {
  const options = () => within(screen.getByRole("dialog", { name: "Command palette" })).getAllByRole("option").map((o) => o.textContent ?? "");

  it("the palette lists the pages this user may open, and a page's actions only while it is shown", async () => {
    open("#/scripts", { signedIn: "sam" });
    await table("Scripts");
    await press(/^Commands/);
    expect(options().filter((o) => o.startsWith("Go to"))).toEqual(["Go to Home", "Go to Scripts", "Go to Notifications", "Go to Account", "Go to Settings"]);
    expect(options().some((o) => o.startsWith("New script"))).toBe(false); // staff can't add one

    cleanup();
    open("#/scripts");
    await table("Scripts");
    await press(/^Commands/);
    expect(options()[0]).toContain("New script");
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "settings" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await heading("Settings")).toBeTruthy();
    key("k", { ctrlKey: true });
    expect(options().some((o) => o.startsWith("New script"))).toBe(false);
  });

  it("n starts a script; shortcuts stay quiet while typing or with a dialog open; ? lists them", async () => {
    open("#/scripts");
    await table("Scripts");
    key("?", { shiftKey: true });
    const help = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(help.textContent).toContain("New script");
    expect(help.textContent).toContain("Open the command palette");
    key("n");
    expect(screen.queryByLabelText(/^Name/)).toBeNull(); // a dialog is open
    fireEvent.keyDown(help, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    key("n");
    const name = await field(/^Name/);
    await waitFor(() => expect(document.activeElement).toBe(name));
    fireEvent.keyDown(name, { key: "?", shiftKey: true }); // typing
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    expect(screen.getAllByRole("dialog")).toHaveLength(1); // only the form's own
  });
});
