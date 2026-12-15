/**
 * `HistoryTable`: audit entries in a `ServerTable`, for a record's own history (the script page) and for the whole
 * log (`#/audit`).
 */

import type { Page, PageQuery } from "../api/api.js";
import type { AuditEntry } from "../api/audit-api.js";
import { type Column, ServerTable } from "../shell/table.js";
import { when } from "../shell/ui.js";

/** How a stored value reads: "—" for none, text as is, anything else as JSON. */
export function showValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Each changed field as "title: Milk → Oat milk", or "—" when the entry keeps no values (a password change). */
function Changes({ entry }: { entry: AuditEntry }) {
  const fields = Object.entries(entry.changes);
  if (!fields.length) return "—";
  return (
    <ul className="app-changes">
      {fields.map(([name, { old, new: next }]) => <li key={name}><strong>{name}: </strong>{`${showValue(old)} → ${showValue(next)}`}</li>)}
    </ul>
  );
}

export function HistoryTable(props: { caption: string; load(query: PageQuery): Promise<Page<AuditEntry>>; showRecord?: boolean; reloadKey?: unknown }) {
  const columns: Column<AuditEntry>[] = [
    { key: "at", label: "When", sortable: true, cell: (e) => when(e.at) },
    { key: "actor", label: "Who", sortable: true, cell: (e) => <span>{e.actor_name}<span className="app-muted"> via {e.via}</span></span> },
    ...(props.showRecord ? [{ key: "entity", label: "Record", sortable: true, cell: (e: AuditEntry) => `${e.entity} #${e.entity_id} ${e.label}`.trim() }] : []),
    { key: "action", label: "Action", sortable: true, cell: (e) => e.action.replace(/_/g, " ") },
    { key: "changes", label: "Changes", cell: (e) => <Changes entry={e} /> },
  ];
  return (
    <ServerTable<AuditEntry>
      caption={props.caption}
      columns={columns}
      load={props.load}
      rowKey={(e) => e.id}
      sort="-at"
      filterLabel={`Filter ${props.caption.toLowerCase()}`}
      empty="No changes recorded."
      reloadKey={props.reloadKey}
    />
  );
}
