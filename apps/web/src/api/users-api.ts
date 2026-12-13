/**
 * Clients for the users feature (`packages/script_runner/.../features/users/routes.py`):
 * `AuthClient` (`/api/auth`: sign in and out, your account, your API tokens) and
 * `UsersClient` (`/api/users`: admins managing everyone).
 */

import { type ScriptRunnerApi, saveSessionToken } from "./api.js";

export type Role = "admin" | "staff";

export interface User {
  id: number;
  username: string;
  role: Role;
  active: boolean;
  created_at: string;
}

export interface ApiToken {
  id: number;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface CreatedToken {
  /** The token itself: shown this once, never again. */
  token: string;
  info: ApiToken;
}

export class AuthClient {
  constructor(private readonly api: ScriptRunnerApi) {}

  /** Whether anyone can sign in yet (needs no sign-in). */
  status(): Promise<{ users: boolean }> {
    return this.api.request("/api/auth/status");
  }

  /** Sign in: a cookie on the same origin, a saved bearer token on another one. */
  async login(username: string, password: string): Promise<User> {
    const bearer = this.api.wantsBearer();
    const result = await this.api.request<{ user: User; token: string | null }>("/api/auth/login", {
      method: "POST",
      body: { username, password, bearer },
    });
    if (bearer && result.token) saveSessionToken(result.token);
    return result.user;
  }

  /** Sign this browser out (the saved token is forgotten even if the API can't be reached). */
  async logout(): Promise<void> {
    try {
      await this.api.request<void>("/api/auth/logout", { method: "POST" });
    } finally {
      saveSessionToken("");
    }
  }

  me(): Promise<User> {
    return this.api.request<User>("/api/auth/me");
  }

  changePassword(current: string, next: string): Promise<void> {
    return this.api.request<void>("/api/auth/password", { method: "POST", body: { current, new: next } });
  }

  tokens(): Promise<ApiToken[]> {
    return this.api.request<ApiToken[]>("/api/auth/tokens");
  }

  createToken(name: string): Promise<CreatedToken> {
    return this.api.request<CreatedToken>("/api/auth/tokens", { method: "POST", body: { name } });
  }

  revokeToken(id: number): Promise<ApiToken> {
    return this.api.request<ApiToken>(`/api/auth/tokens/${id}`, { method: "DELETE" });
  }
}

export class UsersClient {
  constructor(private readonly api: ScriptRunnerApi) {}

  list(): Promise<User[]> {
    return this.api.request<User[]>("/api/users");
  }

  create(username: string, password: string, role: Role): Promise<User> {
    return this.api.request<User>("/api/users", { method: "POST", body: { username, password, role } });
  }

  update(id: number, change: { role?: Role; active?: boolean }): Promise<User> {
    return this.api.request<User>(`/api/users/${id}`, { method: "PATCH", body: change });
  }

  setPassword(id: number, password: string): Promise<void> {
    return this.api.request<void>(`/api/users/${id}/password`, { method: "POST", body: { password } });
  }
}
