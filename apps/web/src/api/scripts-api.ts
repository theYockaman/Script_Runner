/** `ScriptsClient` for the scripts feature (`/api/scripts`, `/api/languages`; `packages/script_runner/.../features/scripts/routes.py`). */

import { type ScriptRunnerApi, type Page, type PageQuery, pageParams } from "./api.js";
import type { AuditEntry } from "./audit-api.js";

/** What a script runs: a command or file path (`command`), or inline `code` in a `language`. */
export interface ScriptIn {
  name: string;
  command?: string | null;
  code?: string | null;
  /** A language id, or null / "auto" to use the file's extension. */
  language?: string | null;
  /** Five-field cron, read in the server's timezone; null for no schedule. */
  schedule?: string | null;
  enabled?: boolean;
  /** `KEY=VALUE` lines. */
  env?: string;
}

/** An edit: only the fields to change. */
export type ScriptChange = Partial<ScriptIn>;

export interface LastRun {
  id: number;
  started_at: string;
  finished_at: string | null;
  exit_code: number | null;
}

export interface Script {
  id: number;
  name: string;
  command: string;
  code: string | null;
  language: string | null;
  schedule: string | null;
  enabled: boolean;
  env: string;
  created_at: string;
  updated_at: string;
  /** When it runs next by itself (UTC), or null. */
  next_run: string | null;
  last_run: LastRun | null;
}

export interface Run {
  id: number;
  script_id: number;
  /** "manual", "schedule" or "imported". */
  trigger: string;
  started_at: string;
  finished_at: string | null;
  exit_code: number | null;
  stdout: string;
  stderr: string;
}

export interface Language {
  id: string;
  label: string;
  extensions: string[];
  /** Whether its interpreter is installed on the server. */
  available: boolean;
}

const one = (id: number | string): string => `/api/scripts/${encodeURIComponent(String(id))}`;

export class ScriptsClient {
  constructor(private readonly api: ScriptRunnerApi) {}

  /** One page: sort by `name` or `created_at` (`-` for descending), `q` searches names and commands. */
  page(query: PageQuery): Promise<Page<Script>> {
    return this.api.request<Page<Script>>(`/api/scripts?${pageParams(query)}`);
  }

  /** Every script, by name, read page by page: for counts and lists across all of them. */
  async all(): Promise<Script[]> {
    const found: Script[] = [];
    for (;;) {
      const page = await this.page({ limit: 100, offset: found.length, sort: "name", q: "" });
      found.push(...page.items);
      if (!page.items.length || found.length >= page.total) return found;
    }
  }

  get(id: number | string): Promise<Script> {
    return this.api.request<Script>(one(id));
  }

  add(script: ScriptIn): Promise<Script> {
    return this.api.request<Script>("/api/scripts", { method: "POST", body: script });
  }

  update(id: number | string, change: ScriptChange): Promise<Script> {
    return this.api.request<Script>(one(id), { method: "PATCH", body: change });
  }

  /** Delete a script and its runs; `keepalive` lets the request outlive the page (see `shell/undo.ts`). */
  delete(id: number | string, options: { keepalive?: boolean } = {}): Promise<void> {
    return this.api.request<void>(one(id), { method: "DELETE", ...options });
  }

  /** Start a run now (admins only); it finishes in the background. */
  run(id: number | string): Promise<{ status: string; run_id: number }> {
    return this.api.request<{ status: string; run_id: number }>(`${one(id)}/run`, { method: "POST" });
  }

  /** One page of the script's runs, newest first, with their output. */
  runs(id: number | string, query: PageQuery): Promise<Page<Run>> {
    return this.api.request<Page<Run>>(`${one(id)}/runs?${pageParams(query)}`);
  }

  /** Who added, edited or deleted the script, newest first. Any signed-in user may see it. */
  history(id: number | string, query: PageQuery): Promise<Page<AuditEntry>> {
    return this.api.request<Page<AuditEntry>>(`${one(id)}/history?${pageParams(query)}`);
  }

  /** The languages scripts can use, and whether each is installed on the server. */
  languages(): Promise<Language[]> {
    return this.api.request<Language[]>("/api/languages");
  }
}

/** "Python", or "From extension" for a file script with no language set. */
export function languageLabel(languages: Language[], id: string | null): string {
  if (!id) return "From extension";
  return languages.find((l) => l.id === id)?.label ?? id;
}

/** Whether a run is still going. */
export const running = (run: { finished_at: string | null } | null): boolean => run !== null && run.finished_at === null;

/** Whether a run ended badly. */
export const failed = (run: { finished_at: string | null; exit_code: number | null } | null): boolean => run !== null && run.finished_at !== null && run.exit_code !== 0;

/** How a run ended, in words: "Running", "OK", "Exit 3". */
export function outcome(run: { finished_at: string | null; exit_code: number | null }): string {
  if (!run.finished_at) return "Running";
  return run.exit_code === 0 ? "OK" : `Exit ${run.exit_code ?? "?"}`;
}
