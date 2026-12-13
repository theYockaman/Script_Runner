/**
 * `createApp`: the page frame (header with the app name, the `NAV` links this user may see,
 * and who is signed in, and a `<main>` for the current view) and the loop that renders a
 * view each time the hash changes. The header is built once and never re-rendered (sign-in
 * only shows or hides parts of it), so navigation stays put in every state. A slow view that
 * finishes after the user has moved on is thrown away, never shown.
 *
 * The Notifications link carries the unread count, refreshed on every page change and each
 * minute while someone is signed in.
 *
 * Sign-in: the shell asks the API who is signed in once (`/api/auth/me`), then sends anyone
 * signed out to `#/login` from a page that needs a user, shows "Admins only" on admin pages
 * to everyone else, and treats any 401 from a view as "signed out". The API checks every
 * request on its own; this only decides what to show.
 *
 * It also owns the commands (`commands.ts`): "Go to" each page, ⌘K / Ctrl+K for the palette
 * (or the header's Commands button), and `?` for the shortcuts; views add their own.
 */

import { ApiError, type ScriptRunnerApi } from "../api/api.js";
import { NotificationsClient } from "../api/notifications-api.js";
import { AuthClient, type User } from "../api/users-api.js";
import type { View, ViewContext } from "../views/view.js";
import { Commands, formatKeys } from "./commands.js";
import { h } from "./dom.js";
import { openHelp } from "./help.js";
import { openPalette } from "./palette.js";
import { ACCESS, NAV, type Route, type RouteName, allowed, href, parseRoute } from "./router.js";

export interface AppOptions {
  api: ScriptRunnerApi;
  views: Record<RouteName, View>;
  notFound: View;
  appName?: string;
}

export interface AppControl {
  /** Render the route in `location.hash` now. Resolves once it is on screen. */
  show(): Promise<void>;
  dispose(): void;
  /** Every command the palette would list now (global and the page's). */
  commands(): readonly { label: string; group: string; keys?: string }[];
}

const signedOut = (error: unknown): boolean => error instanceof ApiError && error.status === 401;
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createApp(root: HTMLElement, options: AppOptions): AppControl {
  const appName = options.appName ?? "Script Runner";
  const auth = new AuthClient(options.api);
  const notifications = new NotificationsClient(options.api);
  const badge = h("span", { class: "badge", hidden: true });
  const links = NAV.map((item) =>
    h("a", { href: href(item.route), "data-route": item.route }, item.label, item.route === "notifications" ? badge : null),
  );
  const who = h("span", { class: "muted" });
  const signOut = h("button", { type: "button", class: "quiet", onclick: () => void leave() }, "Sign out");
  const account = h("div", { class: "row account", hidden: true }, who, signOut);
  const main = h("main", { class: "view" });
  const commands = new Commands();
  // "Go to" a page is offered only to someone who may see it, like the nav links.
  const pages = new Map(NAV.map((item) => [`Go to ${item.label}`, item.route]));
  const mayUse = (label: string): boolean => {
    const route = pages.get(label);
    return route === undefined || allowed(ACCESS[route], user?.role ?? null);
  };
  const palette = (): void => void openPalette(commands.all().filter((command) => mayUse(command.label)));
  const paletteButton = h(
    "button",
    { type: "button", class: "quiet commands-button", "aria-keyshortcuts": "Meta+K Control+K", onclick: palette },
    "Commands ",
    h("kbd", {}, formatKeys("mod+k")),
  );
  root.replaceChildren(
    h("header", { class: "app-header" }, h("strong", {}, appName), h("nav", {}, ...links), paletteButton, account),
    main,
  );

  for (const item of NAV) {
    commands.addGlobal({ label: `Go to ${item.label}`, group: "Page", run: () => (location.hash = href(item.route)) });
  }
  commands.addGlobal({ label: "Open the command palette", group: "Help", keys: "mod+k", run: palette });
  commands.addGlobal({ label: "Show keyboard shortcuts", group: "Help", keys: "?", run: () => void openHelp(commands.all()) });

  /** Who is signed in: undefined until the API has said, then a user or null. */
  let user: User | null | undefined;
  let current = 0;

  function setUser(next: User | null): void {
    user = next;
    for (const link of links) link.hidden = !allowed(ACCESS[link.dataset.route as RouteName], next?.role ?? null);
    account.hidden = next === null;
    who.textContent = next ? `${next.username} (${next.role})` : "";
  }

  async function whoami(): Promise<User | null> {
    if (user !== undefined) return user;
    try {
      setUser(await auth.me());
    } catch (error) {
      if (!signedOut(error)) throw error;
      setUser(null);
    }
    return user ?? null;
  }

  /** Show the unread count on the Notifications link (nothing when signed out or when it can't be read). */
  async function refreshBadge(): Promise<void> {
    if (!user) {
      badge.hidden = true;
      return;
    }
    const count = await notifications.unread().catch(() => 0);
    badge.textContent = count === 0 ? "" : count > 99 ? "99+" : String(count);
    badge.setAttribute("aria-label", `${count} unread`);
    badge.hidden = count === 0;
  }

  async function leave(): Promise<void> {
    await auth.logout().catch(() => undefined); // signed out here whatever the API says
    setUser(null);
    void refreshBadge();
    location.hash = href("login");
  }

  async function show(): Promise<void> {
    const ticket = ++current;
    commands.clearPage();
    const route: Route | null = parseRoute(location.hash);
    const view = route ? options.views[route.name] : options.notFound;
    const access = route ? ACCESS[route.name] : "public";
    for (const link of links) {
      link.classList.toggle("active", link.dataset.route === route?.name);
    }
    document.title = `${view.title} · ${appName}`;
    // Keep the page's heading while it loads, so the layout doesn't jump.
    main.setAttribute("aria-busy", "true");
    main.replaceChildren(h("h1", {}, view.title), h("p", { class: "muted" }, "Loading…"));

    let el: HTMLElement;
    try {
      const me = await whoami().catch((error: unknown) => {
        if (access === "public") return null; // public pages work without the API (Settings fixes the address)
        throw error;
      });
      if (ticket !== current) return;
      if (me === null && access !== "public") {
        location.hash = href("login");
        return;
      }
      if (me && route?.name === "login") {
        location.hash = href("home");
        return;
      }
      if (!allowed(access, me?.role ?? null)) {
        el = h("div", { class: "error", role: "alert" }, "Admins only");
      } else {
        const ctx: ViewContext = {
          api: options.api,
          user: me,
          setUser,
          params: route?.params ?? {},
          navigate: (name, params) => {
            location.hash = href(name, params);
          },
          refresh: () => void show(),
          command: (label, run, keys) => {
            if (ticket === current) commands.addPage({ label, group: "Action", keys, run });
          },
        };
        el = await view.render(ctx);
      }
    } catch (error) {
      if (signedOut(error) && access !== "public") {
        setUser(null);
        if (ticket === current) location.hash = href("login");
        return;
      }
      // The error shows where the page would be, with a way to load it again.
      el = h(
        "div",
        { class: "stack" },
        h("div", { class: "error", role: "alert" }, message(error)),
        h("button", { type: "button", onclick: () => void show() }, "Try again"),
      );
    }
    if (ticket !== current) return;
    main.removeAttribute("aria-busy");
    main.replaceChildren(h("h1", {}, view.title), el);
    await refreshBadge();
  }

  const onHash = (): void => void show();
  const onKey = (event: KeyboardEvent): void => void commands.handle(event);
  window.addEventListener("hashchange", onHash);
  document.addEventListener("keydown", onKey);
  const timer = setInterval(() => void refreshBadge(), 60_000);
  return {
    show,
    dispose: () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("keydown", onKey);
      clearInterval(timer);
    },
    commands: () => commands.all().filter((command) => mayUse(command.label)),
  };
}
