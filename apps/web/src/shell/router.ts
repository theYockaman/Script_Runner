/**
 * Hash routes (`#/scripts/3`), so the built app works from any static host and from
 * `script-runner-api` without server-side routing. To add a page: add its pattern here and who may
 * see it in `ACCESS`, its view in `src/views/`, and map the two in `main.ts` (TypeScript
 * fails the build if a route has no view or no access).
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

/** The header's links, in order. A link shows only to those its route's `ACCESS` allows. */
export const NAV: readonly { route: RouteName; label: string }[] = [
  { route: "home", label: "Home" },
  { route: "scripts", label: "Scripts" },
  { route: "notifications", label: "Notifications" },
  { route: "users", label: "Users" },
  { route: "audit", label: "Audit" },
  { route: "account", label: "Account" },
  { route: "settings", label: "Settings" },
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
