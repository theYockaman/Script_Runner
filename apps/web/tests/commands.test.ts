import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type AppControl, createApp } from "../src/shell/app.js";
import { type Command, Commands, formatKeys, isTyping, matches } from "../src/shell/commands.js";
import { h } from "../src/shell/dom.js";
import { filterCommands, openPalette } from "../src/shell/palette.js";
import { accountView } from "../src/views/account.js";
import { auditView } from "../src/views/audit.js";
import { homeView } from "../src/views/home.js";
import { loginView } from "../src/views/login.js";
import { notFoundView } from "../src/views/not-found.js";
import { scriptView } from "../src/views/script.js";
import { scriptsView } from "../src/views/scripts.js";
import { notificationsView } from "../src/views/notifications.js";
import { settingsView } from "../src/views/settings.js";
import { usersView } from "../src/views/users.js";
import { fakeServer } from "./fake-api.js";

const key = (k: string, init: KeyboardEventInit = {}): KeyboardEvent => new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
const press = (target: EventTarget, k: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = key(k, init);
  target.dispatchEvent(event);
  return event;
};
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => document.body.replaceChildren());

describe("keys", () => {
  it("matches mod (⌘ or Ctrl), plain keys without modifiers, and ? with Shift", () => {
    expect(matches(key("k", { metaKey: true }), "mod+k")).toBe(true);
    expect(matches(key("K", { ctrlKey: true }), "mod+k")).toBe(true);
    expect(matches(key("k"), "mod+k")).toBe(false);
    expect(matches(key("n"), "n")).toBe(true);
    expect(matches(key("n", { ctrlKey: true }), "n")).toBe(false);
    expect(matches(key("n", { altKey: true }), "n")).toBe(false);
    expect(matches(key("?", { shiftKey: true }), "?")).toBe(true);
    expect(["⌘K", "Ctrl+K"]).toContain(formatKeys("mod+k"));
    expect(formatKeys("?")).toBe("?");
  });

  it("knows when someone is typing", () => {
    expect(isTyping(h("input", {}))).toBe(true);
    expect(isTyping(h("input", { type: "search" }))).toBe(true);
    expect(isTyping(h("textarea", {}))).toBe(true);
    expect(isTyping(h("input", { type: "checkbox" }))).toBe(false);
    expect(isTyping(h("button", {}))).toBe(false);
    expect(isTyping(document.body)).toBe(false);
  });

  it("runs a command's shortcut, never while typing or with a dialog open", () => {
    const ran: string[] = [];
    const commands = new Commands();
    commands.addGlobal({ label: "Help", group: "Help", keys: "?", run: () => ran.push("help") });
    commands.addPage({ label: "Add note", group: "Action", keys: "n", run: () => ran.push("add") });
    const field = h("input", {});
    document.body.append(field);
    const listener = (e: KeyboardEvent): void => void commands.handle(e);
    document.addEventListener("keydown", listener);

    expect(press(document.body, "?", { shiftKey: true }).defaultPrevented).toBe(true);
    press(document.body, "n");
    press(field, "n"); // typing
    press(field, "?", { shiftKey: true });
    const open = h("dialog", {});
    document.body.append(open);
    open.showModal();
    press(document.body, "n");
    expect(ran).toEqual(["help", "add"]);

    open.close();
    commands.clearPage();
    press(document.body, "n");
    expect(ran).toEqual(["help", "add"]); // the page's commands are gone
    document.removeEventListener("keydown", listener);
  });
});

describe("the palette", () => {
  const ran: string[] = [];
  const COMMANDS: Command[] = [
    { label: "Go to Home", group: "Page", run: () => ran.push("home") },
    { label: "Go to Notes", group: "Page", run: () => ran.push("notes") },
    { label: "Add note", group: "Action", keys: "n", run: () => ran.push("add") },
  ];
  beforeEach(() => (ran.length = 0));

  it("filters by every word, in order", () => {
    expect(filterCommands(COMMANDS, "").map((c) => c.label)).toEqual(["Go to Home", "Go to Notes", "Add note"]);
    expect(filterCommands(COMMANDS, "note").map((c) => c.label)).toEqual(["Go to Notes", "Add note"]);
    expect(filterCommands(COMMANDS, "go NOT").map((c) => c.label)).toEqual(["Go to Notes"]);
    expect(filterCommands(COMMANDS, "action").map((c) => c.label)).toEqual(["Add note"]);
  });

  it("is a labelled combobox: type, arrow to an option, Enter runs it and closes", () => {
    const dialog = openPalette(COMMANDS);
    const input = dialog.querySelector<HTMLInputElement>("input[role=combobox]")!;
    expect(document.activeElement).toBe(input);
    expect(dialog.getAttribute("aria-label")).toBe("Command palette");
    expect(input.getAttribute("aria-controls")).toBe(dialog.querySelector("[role=listbox]")!.id);
    const options = (): string[] => [...dialog.querySelectorAll("[role=option] .label")].map((o) => o.textContent ?? "");
    const selected = (): string | null | undefined => dialog.querySelector("[aria-selected=true] .label")?.textContent;

    input.value = "note";
    input.dispatchEvent(new Event("input"));
    expect(options()).toEqual(["Go to Notes", "Add note"]);
    expect(selected()).toBe("Go to Notes");
    expect(dialog.querySelector("[aria-selected=true] kbd")).toBeNull();
    press(input, "ArrowDown");
    expect(selected()).toBe("Add note");
    expect(input.getAttribute("aria-activedescendant")).toBe(dialog.querySelector("[aria-selected=true]")!.id);
    press(input, "ArrowDown"); // wraps
    expect(selected()).toBe("Go to Notes");
    press(input, "ArrowUp");
    press(input, "Enter");
    expect(ran).toEqual(["add"]);
    expect(dialog.open).toBe(false);
  });

  it("says when nothing matches, and Enter then does nothing", () => {
    const dialog = openPalette(COMMANDS);
    const input = dialog.querySelector<HTMLInputElement>("input")!;
    input.value = "zzz";
    input.dispatchEvent(new Event("input"));
    expect(dialog.querySelector("[role=listbox]")?.textContent).toBe("No matches");
    expect(input.hasAttribute("aria-activedescendant")).toBe(false);
    press(input, "Enter");
    expect(ran).toEqual([]);
    expect(dialog.open).toBe(true);
  });
});

describe("in the app", () => {
  let app: AppControl;
  const VIEWS = {
    home: homeView, scripts: scriptsView, script: scriptView, notifications: notificationsView, users: usersView,
    audit: auditView, account: accountView, settings: settingsView, login: loginView,
  };
  /** Start the app on a fake server; an admin is signed in unless `signedIn` says otherwise. */
  function start(signedIn?: string): void {
    app?.dispose();
    const root = document.createElement("div");
    document.body.replaceChildren(root);
    app = createApp(root, { api: fakeServer({ signedIn }).api, views: VIEWS, notFound: notFoundView });
  }
  beforeEach(() => start());
  afterEach(() => app.dispose());

  it("lists every page; the Scripts page adds 'New script' (n) only while it is shown", async () => {
    location.hash = "#/";
    await app.show();
    expect(app.commands().map((c) => c.label)).toEqual([
      "Go to Home", "Go to Scripts", "Go to Notifications", "Go to Users", "Go to Audit", "Go to Account", "Go to Settings",
      "Open the command palette", "Show keyboard shortcuts"]);
    location.hash = "#/scripts";
    await app.show();
    expect(app.commands()[0]).toMatchObject({ label: "New script", keys: "n" });

    press(document.body, "n");
    expect(document.activeElement?.getAttribute("name")).toBe("name");
    expect((document.activeElement as HTMLInputElement).value).toBe(""); // the n wasn't typed into it

    location.hash = "#/settings";
    await app.show();
    expect(app.commands().map((c) => c.label)).not.toContain("New script");
  });

  it("offers 'Go to' only for the pages this user may see, in the palette too", async () => {
    start("sam"); // staff: no Users page
    location.hash = "#/";
    await app.show();
    const labels = app.commands().map((c) => c.label);
    expect(labels).toContain("Go to Scripts");
    expect(labels).not.toContain("Go to Users");
    expect(labels).not.toContain("Go to Audit");

    document.querySelector<HTMLButtonElement>(".commands-button")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("dialog.palette")!;
    const options = [...dialog.querySelectorAll("[role=option]")].map((o) => o.textContent ?? "");
    expect(options.some((o) => o.includes("Go to Scripts"))).toBe(true);
    expect(options.some((o) => o.includes("Go to Users"))).toBe(false);
    dialog.close();
    dialog.remove();
  });

  it("opens the palette from the header button or ⌘K/Ctrl+K, and ? shows the shortcuts", async () => {
    await app.show();
    document.querySelector<HTMLButtonElement>(".commands-button")!.click();
    expect(document.querySelector("dialog.palette")).not.toBeNull();
    document.querySelector<HTMLDialogElement>("dialog.palette")!.close();
    await settle();

    press(document.body, "k", { ctrlKey: true });
    const palette = document.querySelector<HTMLDialogElement>("dialog.palette")!;
    const input = palette.querySelector<HTMLInputElement>("input")!;
    input.value = "settings";
    input.dispatchEvent(new Event("input"));
    press(input, "Enter");
    await settle();
    expect(location.hash).toBe("#/settings");

    press(document.body, "?", { shiftKey: true });
    const help = document.querySelector<HTMLDialogElement>("dialog.help")!;
    expect(help.querySelector("h2")?.textContent).toBe("Keyboard shortcuts");
    expect([...help.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["Open the command palette", "Show keyboard shortcuts"]);
    expect(document.activeElement?.textContent).toBe("Close");
  });
});
