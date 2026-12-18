/** `AuditClient` for the audit log (`/api/audit`, admins only; `packages/script_runner/.../features/audit/`). */

import { type ScriptRunnerApi, type Page, type PageQuery, pageParams } from "./api.js";

/** One change: who (`actor_name`, `via`), what (`entity`, `entity_id`, `action`, `changes`), when (`at`). */
export interface AuditEntry {
  id: number;
  at: string;
  actor_id: number | null;
  actor_name: string;
  via: string;
  entity: string;
  entity_id: string;
  action: string;
  label: string;
  /** Each changed field's old and new value (null: there was none). Never a secret. */
  changes: Record<string, { old: unknown; new: unknown }>;
}

export class AuditClient {
  constructor(private readonly api: ScriptRunnerApi) {}

  /** One page of the whole log: sort by `at`, `actor`, `entity` or `action`; `q` searches. */
  page(query: PageQuery, entity?: string): Promise<Page<AuditEntry>> {
    const params = pageParams(query) + (entity ? `&entity=${encodeURIComponent(entity)}` : "");
    return this.api.request<Page<AuditEntry>>(`/api/audit?${params}`);
  }
}
