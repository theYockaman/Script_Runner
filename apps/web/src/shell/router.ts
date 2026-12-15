/**
 * Hash routes (`#/scripts/3`), so the built app works from any static host and from
 * `script-runner-api` without server-side routing. To add a page: add its pattern here and who may
 * see it in `ACCESS`, its page in `src/views/`, and map the two in `App.tsx` (TypeScript
 * fails the build if a route has no page or no access).
 */

export const ROUTES = {
  home: "",
  scripts: "scripts",
  script: "scripts/:id",
  notifications: "notifications",
  users: "users",
  audit: "audit",
  account: "account",
  settings: "settings",
  login: "login",
} as const;

export type RouteName = keyof typeof ROUTES;

/**
 * Who may see each page: anyone (`public`), any signed-in user (`user`), or admins (`admin`).
 * This only decides what the shell shows; the API checks every request itself.
 */
export type Access = "public" | "user" | "admin";

export const ACCESS: Record<RouteName, Access> = {
  home: "user",
  scripts: "user",
  script: "user",
  notifications: "user",
  users: "admin",
  audit: "admin",
  account: "user",
  settings: "public", // the mobile apps set the API address here before anyone can sign in
  login: "public",
};

export interface Route {
  name: RouteName;
  params: Record<string, string>;
}

/**
 * The pages people can go to, in order: `main` and `admin` ones are in the sidebar, `menu` ones in the account menu
 * at the top right. The palette lists them all. One a user may not open is dimmed in the sidebar, not hidden.
 */
export const NAV: readonly { route: RouteName; label: string; place: "main" | "admin" | "menu" }[] = [
  { route: "home", label: "Home", place: "main" },
  { route: "scripts", label: "Scripts", place: "main" },
  { route: "notifications", label: "Notifications", place: "main" },
  { route: "users", label: "Users", place: "admin" },
  { route: "audit", label: "Audit", place: "admin" },
  { route: "account", label: "Account", place: "menu" },
  { route: "settings", label: "Settings", place: "menu" },
];

/** Whether someone with `role` (null: signed out) may see a page with this access. */
export function allowed(access: Access, role: "admin" | "staff" | null): boolean {
  if (access === "public") return true;
  if (access === "user") return role !== null;
  return role === "admin";
}

/** The route a hash (`#/scripts/3`, `#scripts/3` or `""`) names, or null when none matches. */
export function parseRoute(hash: string): Route | null {
  const path = hash.replace(/^#\/?/, "").replace(/\/+$/, "");
  const parts = path === "" ? [] : path.split("/");
  for (const [name, pattern] of Object.entries(ROUTES) as [RouteName, string][]) {
    const want = pattern === "" ? [] : pattern.split("/");
    if (want.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const matched = want.every((segment, i) => {
      const got = parts[i] ?? "";
      if (segment.startsWith(":")) {
        params[segment.slice(1)] = decodeURIComponent(got);
        return got !== "";
      }
      return segment === got;
    });
    if (matched) return { name, params };
  }
  return null;
}

/** The hash link for a route: `href("script", { id: "3" })` is `#/scripts/3`. */
export function href(name: RouteName, params: Record<string, string> = {}): string {
  const path = ROUTES[name].split("/").map((segment) =>
    segment.startsWith(":") ? encodeURIComponent(params[segment.slice(1)] ?? "") : segment,
  );
  return `#/${path.join("/")}`;
}
