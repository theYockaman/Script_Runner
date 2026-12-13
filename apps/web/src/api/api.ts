/**
 * Typed client for the ScriptRunner API (apps/api). Feature clients (`scripts-api.ts`, `users-api.ts`)
 * wrap one `ScriptRunnerApi`, so every call shares its address, sign-in and `ApiError` messages.
 *
 * The address is read on each request, so a change on the Settings page applies at once: the
 * one saved in this browser (`script_runner.apiUrl`), else the build's `VITE_SCRIPT_RUNNER_API_URL` (the
 * mobile apps set it), else "" (the page's own origin).
 *
 * How requests are signed in depends on where the API is:
 * - Same origin (the API serves this page, Vite's proxy, the desktop app): the HttpOnly
 *   session cookie from sign-in. Scripts on the page can't read it.
 * - Another origin (the mobile apps): the session token sign-in returned, saved in this
 *   browser (`script_runner.session`) and sent as `Authorization: Bearer`.
 * Every request also sends `X-Requested-With: script_runner`, which the API requires before it lets a
 * cookie change anything (a page on another site can't send that header).
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface Health {
  ok: boolean;
  env: string;
  database: string;
  jobs: string[];
}

/** One page of a list the API pages, sorts and filters (`core/paging.py`). */
export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  sort: string | null;
  q: string;
}

/** What to ask a paged list for: `sort` is a column name, `-name` for descending; `q` searches. */
export interface PageQuery {
  limit: number;
  offset: number;
  sort: string | null;
  q: string;
}

/** `limit=25&offset=0&sort=title&q=milk`, leaving out what's unset. */
export function pageParams(query: PageQuery): string {
  const params = new URLSearchParams({ limit: String(query.limit), offset: String(query.offset) });
  if (query.sort) params.set("sort", query.sort);
  if (query.q) params.set("q", query.q);
  return params.toString();
}

export interface ApiOptions {
  /** API origin; "" is the page's own origin: the Vite proxy, or script-runner-api serving dist/. */
  baseUrl?: () => string;
  /** The bearer session token, for an API on another origin ("" for none). */
  token?: () => string;
  fetch?: typeof fetch;
}

export interface Connection {
  /** API origin such as `https://script_runner.example.com`; "" means the build's default. */
  url: string;
}

const STORAGE = { url: "script_runner.apiUrl", session: "script_runner.session", oldKey: "script_runner.apiKey" } as const;

/** The build's default API origin (`VITE_SCRIPT_RUNNER_API_URL`), or "" for the page's own origin. */
export const DEFAULT_API_URL: string = (import.meta.env.VITE_SCRIPT_RUNNER_API_URL as string | undefined) ?? "";

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return ""; // storage blocked, as in some private windows
  }
}

function write(key: string, value: string): boolean {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** What this browser saved on the Settings page ("" when unset). */
export function savedConnection(): Connection {
  return { url: read(STORAGE.url) };
}

/** Save (or, with "", clear) the address. Returns false when storage is blocked. */
export function saveConnection(connection: Connection): boolean {
  write(STORAGE.oldKey, ""); // the shared API key from 0.1.0 is gone; don't leave it behind
  const url = connection.url.trim().replace(/\/+$/, "");
  if (url !== read(STORAGE.url)) saveSessionToken(""); // a session belongs to one API
  return write(STORAGE.url, url);
}

/** The bearer session token this browser holds for an API on another origin ("" for none). */
export function sessionToken(): string {
  return read(STORAGE.session);
}

/** Keep (or, with "", forget) the bearer session token. */
export function saveSessionToken(token: string): boolean {
  return write(STORAGE.session, token);
}

/** Whether the API is on another origin, so requests sign in with a bearer token, not the cookie. */
export function usesBearer(url: string = apiUrl()): boolean {
  if (!url) return false;
  try {
    return new URL(url, location.href).origin !== location.origin;
  } catch {
    return true;
  }
}

/** The address requests go to: the saved one, else the build's default. */
export function apiUrl(): string {
  return savedConnection().url || DEFAULT_API_URL;
}

export class ScriptRunnerApi {
  private readonly baseUrl: () => string;
  private readonly token: () => string;
  private readonly fetcher: typeof fetch;

  constructor(options: ApiOptions = {}) {
    this.baseUrl = options.baseUrl ?? apiUrl;
    this.token = options.token ?? (() => (usesBearer(this.baseUrl()) ? sessionToken() : ""));
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Whether sign-in should ask for a bearer token instead of a cookie. */
  wantsBearer(): boolean {
    return usesBearer(this.baseUrl());
  }

  /**
   * Send a request and parse JSON. 204 resolves to undefined; any other failure throws ApiError.
   * `keepalive` lets the request finish after the page closes (for a change sent on `pagehide`).
   */
  async request<T>(path: string, init: { method?: string; body?: unknown; keepalive?: boolean } = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json", "X-Requested-With": "script_runner" };
    const token = this.token();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (init.body !== undefined) headers["Content-Type"] = "application/json";

    const response = await this.fetcher(`${this.baseUrl()}${path}`, {
      method: init.method ?? "GET",
      headers,
      credentials: "same-origin", // the session cookie, never sent to another origin
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      ...(init.keepalive ? { keepalive: true } : {}),
    });
    if (!response.ok) throw new ApiError(response.status, await errorMessage(response));
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  health(): Promise<Health> {
    return this.request<Health>("/health");
  }
}

/** FastAPI's `detail` (a string, or a list of validation errors), or the status text. */
async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) {
      return body.detail.map((d: { msg?: string }) => d.msg ?? JSON.stringify(d)).join("; ");
    }
  } catch {
    // not JSON: fall through
  }
  return `${response.status} ${response.statusText}`.trim();
}
