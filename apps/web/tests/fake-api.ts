/**
 * An in-memory stand-in for the ScriptRunner API, served through a fake `fetch`. It acts like the
 * real one where views depend on it: 401 when signed out, 403 for staff on admin routes,
 * the `X-Requested-With` rule, a cookie session (one per fake) or bearer session tokens.
 */

import { ScriptRunnerApi } from "../src/api/api.js";
import type { AuditEntry } from "../src/api/audit-api.js";
import type { Language, Run, Script } from "../src/api/scripts-api.js";
import type { Notification, Preferences } from "../src/api/notifications-api.js";
import type { ApiToken, User } from "../src/api/users-api.js";

export const PASSWORD = "correct horse battery";

export interface FakeServer {
  api: ScriptRunnerApi;
  scripts: Script[];
  runs: Run[];
  languages: Language[];
  /** Audit entries, oldest first: script adds, edits and deletes. */
  audit: AuditEntry[];
  users: (User & { password: string })[];
  tokens: (ApiToken & { token: string; userId: number })[];
  notifications: (Notification & { userId: number })[];
  preferences: Map<number, Preferences>;
  /** Who the browser's session cookie belongs to (null: no cookie). */
  cookie: string | null;
  calls: { method: string; url: string; auth: string | null; browser: boolean }[];
}

export interface FakeOptions {
  /** Who is signed in with a cookie at the start: "ada" (admin, the default), "sam" (staff) or null. */
  signedIn?: string | null;
  /** Start with no users at all. */
  empty?: boolean;
  baseUrl?: () => string;
}

const json = (status: number, body: unknown): Response =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export function fakeServer(options: FakeOptions = {}): FakeServer {
  const created_at = "2026-12-09T12:00:00Z";
  const server: FakeServer = {
    api: undefined as unknown as ScriptRunnerApi,
    scripts: [],
    runs: [],
    languages: [
      { id: "bash", label: "Bash", extensions: [".sh", ".bash"], available: true },
      { id: "python", label: "Python", extensions: [".py"], available: true },
      { id: "ruby", label: "Ruby", extensions: [".rb"], available: false },
    ],
    audit: [],
    users: options.empty
      ? []
      : [
          { id: 1, username: "ada", role: "admin", active: true, created_at, password: PASSWORD },
          { id: 2, username: "sam", role: "staff", active: true, created_at, password: PASSWORD },
        ],
    tokens: [],
    notifications: [],
    preferences: new Map(),
    cookie: options.signedIn === undefined ? "ada" : options.signedIn,
    calls: [],
  };
  const sessions = new Map<string, string>(); // bearer session token -> username
  let nextId = 1;
  let nextUser = 3;

  /** A page of entries, newest first, searched by label, name or action. */
  const auditPage = (entries: AuditEntry[], url: string): Response => {
    const params = new URL(url, "http://page.local").searchParams;
    const limit = Number(params.get("limit") ?? 25);
    const offset = Number(params.get("offset") ?? 0);
    const q = (params.get("q") ?? "").toLowerCase();
    const found = entries.filter((e) => !q || [e.label, e.actor_name, e.action].some((s) => s.toLowerCase().includes(q))).reverse();
    return json(200, { items: found.slice(offset, offset + limit), total: found.length, limit, offset, sort: "-at", q });
  };

  const show = ({ password: _password, ...user }: User & { password: string }): User => user;

  const fetcher = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input);
    const method = init.method ?? "GET";
    const headers = (init.headers ?? {}) as Record<string, string>;
    const auth = headers.Authorization ?? null;
    const browser = headers["X-Requested-With"] === "script_runner";
    server.calls.push({ method, url, auth, browser });
    const path = new URL(url, "http://page.local").pathname;
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    if (path === "/api/auth/status") return json(200, { users: server.users.length > 0 });
    if (!browser && method !== "GET" && !auth) return json(403, { detail: "Missing the X-Requested-With: script_runner header" });
    if (path === "/api/auth/login") {
      const user = server.users.find((u) => u.username === String(body.username).toLowerCase());
      if (!user || !user.active || user.password !== body.password) return json(401, { detail: "Wrong username or password" });
      if (body.bearer) {
        const token = `ses_${user.username}_${sessions.size}`;
        sessions.set(token, user.username);
        return json(200, { user: show(user), token });
      }
      server.cookie = user.username;
      return json(200, { user: show(user), token: null });
    }

    const name = auth ? sessions.get(auth.replace("Bearer ", "")) : server.cookie;
    const me = server.users.find((u) => u.username === name && u.active);
    if (!me) return json(401, { detail: "Sign in first" });

    if (path === "/health") return json(200, { ok: true, env: "test", database: "ok", jobs: ["scripts.run_due"] });
    if (path === "/api/auth/me") return json(200, show(me));
    if (path === "/api/auth/logout") {
      if (auth) sessions.delete(auth.replace("Bearer ", ""));
      else server.cookie = null;
      return json(204, null);
    }
    if (path === "/api/auth/password") {
      if (body.current !== me.password) return json(422, { detail: "the current password is wrong" });
      me.password = String(body.new);
      return json(204, null);
    }
    if (path === "/api/auth/tokens" && method === "GET") {
      return json(200, server.tokens.filter((t) => t.userId === me.id).map(({ token: _t, userId: _u, ...t }) => t));
    }
    if (path === "/api/auth/tokens") {
      const token = `tok_fake${server.tokens.length}`;
      const info = { id: server.tokens.length + 1, name: String(body.name), prefix: token.slice(0, 12), created_at, last_used_at: null, revoked_at: null };
      server.tokens.unshift({ ...info, token, userId: me.id });
      return json(201, { token, info });
    }
    const revoke = /^\/api\/auth\/tokens\/(\d+)$/.exec(path);
    if (revoke) {
      const token = server.tokens.find((t) => t.id === Number(revoke[1]) && t.userId === me.id);
      if (!token) return json(404, { detail: "No such token" });
      token.revoked_at = created_at;
      return json(200, token);
    }

    if (path.startsWith("/api/users")) {
      if (me.role !== "admin") return json(403, { detail: "Admins only" });
      const one = /^\/api\/users\/(\d+)(\/password)?$/.exec(path);
      if (path === "/api/users" && method === "GET") return json(200, server.users.map(show));
      if (path === "/api/users") {
        if (server.users.some((u) => u.username === String(body.username).toLowerCase())) {
          return json(422, { detail: `username '${String(body.username)}' is taken` });
        }
        const user = { id: nextUser++, username: String(body.username).toLowerCase(), role: body.role as User["role"], active: true, created_at, password: String(body.password) };
        server.users.push(user);
        return json(201, show(user));
      }
      const user = one ? server.users.find((u) => u.id === Number(one[1])) : undefined;
      if (!user) return json(404, { detail: "No such user" });
      if (one?.[2]) {
        user.password = String(body.password);
        return json(204, null);
      }
      if (body.role !== undefined) user.role = body.role as User["role"];
      if (body.active !== undefined) user.active = Boolean(body.active);
      return json(200, show(user));
    }

    if (path.startsWith("/api/notifications")) {
      const mine = server.notifications.filter((n) => n.userId === me.id);
      const one = /^\/api\/notifications\/(\d+)\/read$/.exec(path);
      if (path === "/api/notifications") return json(200, [...mine].reverse().map(({ userId: _u, ...n }) => n));
      if (path === "/api/notifications/unread") return json(200, { count: mine.filter((n) => !n.read_at).length });
      if (path === "/api/notifications/read-all") {
        const unread = mine.filter((n) => !n.read_at);
        for (const n of unread) n.read_at = created_at;
        return json(200, { count: unread.length });
      }
      if (one) {
        const found = mine.find((n) => n.id === Number(one[1]));
        if (!found) return json(404, { detail: "No such notification" });
        found.read_at = created_at;
        return json(204, null);
      }
      if (path === "/api/notifications/preferences") {
        const available = { email: true, push: false };
        if (method === "PUT") {
          const prefs = body as unknown as Preferences;
          if (prefs.email && !prefs.email_address) return json(422, { detail: "email needs an address" });
          server.preferences.set(me.id, prefs);
        }
        const prefs = server.preferences.get(me.id) ?? { email: false, email_address: null, push: false, ntfy_topic: null };
        return json(200, { ...prefs, available });
      }
    }

    const audited = (action: string, item: Script, changes: AuditEntry["changes"]): void => {
      server.audit.push({ id: server.audit.length + 1, at: created_at, actor_id: me.id, actor_name: me.username, via: "web", entity: "script", entity_id: String(item.id), action, label: item.name, changes });
    };
    if (path === "/api/audit") {
      if (me.role !== "admin") return json(403, { detail: "Admins only" });
      return auditPage(server.audit, url);
    }
    if (path === "/api/languages") return json(200, server.languages);
    const history = /^\/api\/scripts\/(\d+)\/history$/.exec(path);
    if (history) return auditPage(server.audit.filter((e) => e.entity === "script" && e.entity_id === history[1]), url);
    const runsOf = /^\/api\/scripts\/(\d+)\/runs$/.exec(path);
    if (runsOf) {
      const params = new URL(url, "http://page.local").searchParams;
      const limit = Number(params.get("limit") ?? 25);
      const offset = Number(params.get("offset") ?? 0);
      const found = server.runs.filter((r) => r.script_id === Number(runsOf[1])).reverse();
      return json(200, { items: found.slice(offset, offset + limit), total: found.length, limit, offset, sort: "-started_at", q: "" });
    }
    const writes = method !== "GET";
    if (writes && path.startsWith("/api/scripts") && me.role !== "admin") return json(403, { detail: "Admins only" });
    const runNow = /^\/api\/scripts\/(\d+)\/run$/.exec(path);
    if (runNow) {
      const found = server.scripts.find((x) => x.id === Number(runNow[1]));
      if (!found) return json(404, { detail: "Script not found" });
      // The fake runs at once: code or a command containing "exit 1" fails, anything else prints "ran".
      const failed = (found.code ?? found.command).includes("exit 1");
      const before = server.runs.filter((r) => r.script_id === found.id).at(-1);
      const run: Run = { id: server.runs.length + 1, script_id: found.id, trigger: "manual", started_at: created_at, finished_at: "2026-12-09T12:00:02Z", exit_code: failed ? 1 : 0, stdout: failed ? "" : "ran\n", stderr: failed ? "boom" : "" };
      server.runs.push(run);
      found.last_run = { id: run.id, started_at: run.started_at, finished_at: run.finished_at, exit_code: run.exit_code };
      if (failed && (!before || before.exit_code === 0)) {
        for (const admin of server.users.filter((u) => u.active && u.role === "admin")) {
          server.notifications.push({ id: server.notifications.length + 1, userId: admin.id, kind: "script.failed", title: `${found.name} failed`, body: "Exit code 1", link: `#/scripts/${found.id}`, created_at, read_at: null, deliveries: [] });
        }
      }
      return json(202, { status: "queued", run_id: run.id });
    }

    const one = /^\/api\/scripts\/(\d+)$/.exec(path);
    if (path === "/api/scripts" && method === "GET") {
      const params = new URL(url, "http://page.local").searchParams;
      const limit = Number(params.get("limit") ?? 25);
      const offset = Number(params.get("offset") ?? 0);
      const sort = params.get("sort") ?? "name";
      const q = (params.get("q") ?? "").toLowerCase();
      const key = sort.replace(/^-/, "") as "name" | "created_at";
      if (key !== "name" && key !== "created_at") return json(422, { detail: `can't sort by '${key}'` });
      const found = server.scripts.filter((x) => !q || x.name.toLowerCase().includes(q) || x.command.toLowerCase().includes(q));
      const value = (x: Script): string | number => (key === "name" ? x.name : x.id);
      found.sort((a, b) => (value(a) < value(b) ? -1 : value(a) > value(b) ? 1 : a.id - b.id) * (sort.startsWith("-") ? -1 : 1));
      return json(200, { items: found.slice(offset, offset + limit), total: found.length, limit, offset, sort, q });
    }
    /** The real API's checks on a whole script, in short. */
    const problem = (x: { name: string; command: string; code: string | null; language: string | null }): string | null => {
      if (!x.name.trim()) return "name must not be empty";
      if (x.command && x.code) return "Provide either a command/file path or inline code, not both";
      if (!x.command && !x.code) return "Provide a command/file path or inline code";
      if (x.code && !x.language) return "Inline code needs a language (only file paths can use their extension)";
      return null;
    };
    if (path === "/api/scripts" && method === "POST") {
      const input = body as { name: string; command?: string | null; code?: string | null; language?: string | null; schedule?: string | null; enabled?: boolean; env?: string };
      const added: Script = {
        id: nextId++, name: input.name.trim(), command: (input.command ?? "").trim(), code: input.code || null, language: input.language ?? null,
        schedule: input.schedule ?? null, enabled: input.enabled ?? true, env: input.env ?? "", created_at, updated_at: created_at,
        next_run: input.schedule ? "2026-12-10T08:00:00Z" : null, last_run: null,
      };
      const wrong = problem(added);
      if (wrong) return json(422, { detail: wrong });
      server.scripts.push(added);
      audited("added", added, { name: { old: null, new: added.name }, command: { old: null, new: added.command } });
      return json(201, added);
    }
    if (one) {
      const index = server.scripts.findIndex((x) => x.id === Number(one[1]));
      if (index < 0) return json(404, { detail: "Script not found" });
      const found = server.scripts[index]!;
      if (method === "DELETE") {
        audited("deleted", found, { name: { old: found.name, new: null } });
        server.scripts.splice(index, 1);
        return json(204, null);
      }
      if (method === "PATCH") {
        const change = body as Partial<Script>;
        const next: Script = { ...found, ...change, name: (change.name ?? found.name).trim() };
        const wrong = problem(next);
        if (wrong) return json(422, { detail: wrong });
        const changes: AuditEntry["changes"] = {};
        for (const key of ["name", "command", "code", "language", "schedule", "enabled"] as const) {
          if (next[key] !== found[key]) changes[key] = { old: found[key], new: next[key] };
        }
        if (next.env !== found.env) changes.env_changed = { old: null, new: ["…"] };
        if (Object.keys(changes).length) audited("changed", next, changes);
        server.scripts[index] = next;
        return json(200, next);
      }
      return json(200, found);
    }
    return json(404, { detail: "Not Found" });
  };

  server.api = new ScriptRunnerApi({ fetch: fetcher as typeof fetch, baseUrl: options.baseUrl });
  return server;
}
