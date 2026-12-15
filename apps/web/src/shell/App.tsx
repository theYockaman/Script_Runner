/**
 * The app: toasts and confirms, who is signed in, the frame (the kit's `AppLayout`), and the page for the current
 * hash route.
 *
 * The sidebar has the same items in the same place for everyone; ones a user may not open are dimmed ("Admins
 * only"). Notifications carries the unread count, refreshed on every page change and each minute. Account, Settings
 * and Sign out are in the menu at the top right. ⌘K / Ctrl+K opens the palette and `?` the shortcuts; pages add
 * their own actions to both (`commands.tsx`).
 *
 * Signed-out people are sent to Sign in from any page that needs a user, and admin pages show "Admins only" to
 * staff. The API checks every request itself: this only decides what to show.
 */

import { Alert, BrandLogo, BrandProvider, CommandPalette, IconButton, Link, ShortcutsHelp, type Command, type IconName, type SidebarSection } from "@theyockaman/ui";
import { AppLayout } from "@theyockaman/ui/templates/app-shell";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, type ScriptRunnerApi } from "../api/api.js";
import { NotificationsClient } from "../api/notifications-api.js";
import { AuthClient, type User } from "../api/users-api.js";
import { AccountPage } from "../views/Account.js";
import { AuditPage } from "../views/Audit.js";
import { HomePage } from "../views/Home.js";
import { LoginPage } from "../views/Login.js";
import { NotFoundPage } from "../views/NotFound.js";
import { NotificationsPage } from "../views/Notifications.js";
import { ScriptPage } from "../views/Script.js";
import { ScriptsPage } from "../views/Scripts.js";
import { SettingsPage } from "../views/Settings.js";
import { UsersPage } from "../views/Users.js";
import { CommandsContext, type PageCommand, formatKeys, usePaletteFocus, useShortcuts } from "./commands.js";
import { ConfirmProvider } from "./confirm.js";
import { ACCESS, NAV, type RouteName, allowed, href, parseRoute } from "./router.js";
import { type Session, SessionContext } from "./session.js";
import { ToastArea } from "./toast.js";
import { LoadError, Loading } from "./ui.js";

/** The name and Script Runner's own icon (public/logo.svg). */
export const BRAND = { name: "Script Runner", markUrl: "/logo.svg" };

/** Each route's tab title and page. Typed by `RouteName`, so a route without a page fails the build. */
const PAGES: Record<RouteName, { title: string; page(params: Record<string, string>): ReactNode }> = {
  home: { title: "Home", page: () => <HomePage /> },
  scripts: { title: "Scripts", page: () => <ScriptsPage /> },
  script: { title: "Script", page: ({ id = "" }) => <ScriptPage key={id} id={id} /> },
  notifications: { title: "Notifications", page: () => <NotificationsPage /> },
  users: { title: "Users", page: () => <UsersPage /> },
  audit: { title: "Audit log", page: () => <AuditPage /> },
  account: { title: "Account", page: () => <AccountPage /> },
  settings: { title: "Settings", page: () => <SettingsPage /> },
  login: { title: "Sign in", page: () => <LoginPage /> },
};

const ICONS: Record<RouteName, IconName> = {
  home: "home", scripts: "terminal", script: "terminal", notifications: "bell", users: "users", audit: "history",
  account: "user", settings: "settings", login: "log-in",
};

function useHash(): string {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = (): void => setHash(location.hash);
    update(); // it may have changed before this ran
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return hash;
}

export function App({ api }: { api: ScriptRunnerApi }) {
  return (
    <BrandProvider brand={BRAND}>
      <ConfirmProvider>
        <Shell api={api} />
        <ToastArea />
      </ConfirmProvider>
    </BrandProvider>
  );
}

function Shell({ api }: { api: ScriptRunnerApi }) {
  const hash = useHash();
  const route = useMemo(() => parseRoute(hash), [hash]);
  /** undefined until the API has said, then a user or null. */
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [problem, setProblem] = useState<unknown>(null);
  const [unread, setUnread] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [pageCommands, setPageCommands] = useState<readonly PageCommand[]>([]);
  const auth = useMemo(() => new AuthClient(api), [api]);

  const whoami = useCallback(() => {
    setProblem(null);
    auth.me().then(setUser, (error: unknown) => {
      setUser(null);
      if (!(error instanceof ApiError && error.status === 401)) setProblem(error);
    });
  }, [auth]);
  useEffect(whoami, [whoami]);

  const signedIn = Boolean(user);
  const refreshUnread = useCallback(() => {
    if (!signedIn) return setUnread(0);
    new NotificationsClient(api).unread().then(setUnread, () => setUnread(0));
  }, [api, signedIn]);
  useEffect(() => {
    refreshUnread();
    const timer = setInterval(refreshUnread, 60_000);
    return () => clearInterval(timer);
  }, [refreshUnread, hash]);

  const access = route ? ACCESS[route.name] : "user";
  const role = user?.role ?? null;
  useEffect(() => {
    if (user === undefined) return;
    if (user === null && access !== "public" && !problem) location.hash = href("login");
    else if (user && route?.name === "login") location.hash = href("home");
  }, [user, access, problem, route]);

  const title = route ? PAGES[route.name].title : "Not found";
  useEffect(() => {
    document.title = `${title} · ${BRAND.name}`;
  }, [title]);

  const leave = useCallback(async () => {
    await auth.logout().catch(() => undefined); // signed out here whatever the API says
    setUser(null);
    location.hash = href("login");
  }, [auth]);

  const register = useCallback((command: PageCommand) => {
    setPageCommands((old) => [...old, command]);
    return () => setPageCommands((old) => old.filter((c) => c !== command));
  }, []);
  const everywhere: PageCommand[] = [
    { label: "Open the command palette", keys: "mod+k", run: () => setPaletteOpen(true) },
    { label: "Show keyboard shortcuts", keys: "?", run: () => setHelpOpen(true) },
  ];
  useShortcuts([...pageCommands, ...everywhere.filter((c) => c.keys !== "mod+k")]); // the palette listens for ⌘K itself

  usePaletteFocus(paletteOpen);

  const session: Session = { api, user: user ?? null, setUser, route: route ?? { name: "home", params: {} }, refreshUnread };

  let content: ReactNode;
  if (user === undefined) content = <Loading />;
  else if (user === null && access !== "public") content = problem ? <LoadError error={problem} retry={whoami} /> : <Loading />;
  else if (!route) content = <NotFoundPage />;
  else if (!allowed(access, role)) content = <Alert variant="danger">Admins only</Alert>;
  else content = PAGES[route.name].page(route.params);

  if (!user) {
    // Signed out: sign-in is a page of its own; Settings and errors show without the app's frame.
    const frame = user === null && route?.name === "login"
      ? <main><LoginPage apiProblem={problem} /></main>
      : (
        <main className="app-signed-out">
          <BrandLogo variant="mark" showName height={32} className="app-signed-out-brand" />
          <div>{content}</div>
          {user === null && route?.name === "settings" ? <Link href={href("login")}>Back to sign in</Link> : null}
          {user === null && route?.name !== "settings" && problem ? <Link href={href("settings")}>Check the API address in Settings</Link> : null}
        </main>
      );
    return <SessionContext.Provider value={session}>{frame}</SessionContext.Provider>;
  }

  const item = (name: RouteName, label: string): SidebarSection["items"][number] => {
    const mayUse = allowed(ACCESS[name], role);
    return {
      label,
      icon: ICONS[name],
      href: href(name),
      active: route?.name === name || (name === "scripts" && route?.name === "script"),
      count: name === "notifications" && unread > 0 ? <span aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span> : undefined,
      disabled: !mayUse,
      disabledReason: mayUse ? undefined : "Admins only",
    };
  };
  const navigation: SidebarSection[] = [
    { items: NAV.filter((n) => n.place === "main").map((n) => item(n.route, n.label)) },
    { title: "Admin", items: NAV.filter((n) => n.place === "admin").map((n) => item(n.route, n.label)) },
  ];

  const commands: Command[] = [
    ...pageCommands.map((c): Command => ({ id: `page-${c.label}`, label: c.label, group: "This page", shortcut: c.keys && formatKeys(c.keys), onSelect: c.run })),
    ...NAV.filter((n) => allowed(ACCESS[n.route], role)).map((n): Command => ({
      id: `go-${n.route}`, label: `Go to ${n.label}`, group: "Pages", icon: ICONS[n.route], onSelect: () => (location.hash = href(n.route)),
    })),
    { id: "shortcuts", label: "Show keyboard shortcuts", group: "Help", shortcut: "?", onSelect: () => setHelpOpen(true) },
    { id: "sign-out", label: "Sign out", group: "Account", icon: "log-out", onSelect: () => void leave() },
  ];
  const keys = (list: readonly PageCommand[]) => list.filter((c) => c.keys).map((c) => ({ combo: c.keys!, label: c.label }));
  const shortcuts = [{ title: "This page", shortcuts: keys(pageCommands) }, { title: "Everywhere", shortcuts: keys(everywhere) }].filter((g) => g.shortcuts.length);

  return (
    <SessionContext.Provider value={session}>
      <CommandsContext.Provider value={register}>
        <AppLayout
          brand={<BrandLogo variant="mark" showName height={26} />}
          navigation={navigation}
          transition="none"
          headerActions={<IconButton icon="command" label={`Commands (${formatKeys("mod+k")})`} variant="ghost" onClick={() => setPaletteOpen(true)} />}
          user={{
            name: user.username,
            email: `${user.username} (${user.role})`,
            menu: [
              { label: "Account", icon: "user", href: href("account") },
              { label: "Settings", icon: "settings", href: href("settings") },
              { type: "separator" },
              { label: "Sign out", icon: "log-out", onSelect: () => void leave() },
            ],
          }}
        >
          {content}
        </AppLayout>
        {/* A new one each time it opens: the kit's clears the last search a moment too late, so fast typing adds to it. */}
        <CommandPalette key={paletteOpen ? "open" : "closed"} commands={commands} open={paletteOpen} onOpenChange={setPaletteOpen} placeholder="Go to a page or run a command…" />
        <ShortcutsHelp groups={shortcuts} openKey={null} open={helpOpen} onOpenChange={setHelpOpen} />
      </CommandsContext.Provider>
    </SessionContext.Provider>
  );
}
