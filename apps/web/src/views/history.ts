/**
 * `historyTable`: audit entries in a `createTable`, for a record's own history (the script page)
 * and for the whole log (`#/audit`). Values are shown as text, never as HTML.
 */

import type { Page, PageQuery } from "../api/api.js";
import type { AuditEntry } from "../api/audit-api.js";
import { h } from "../shell/dom.js";
import { type Column, type TableControl, createTable } from "../shell/table.js";

/** How a stored value reads: "—" for none, text as is, anything else as JSON. */
export function showValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Each changed field as "title: Milk → Oat milk", or "—" when the entry keeps no values (a password change). */
export function changesCell(entry: AuditEntry): Node | string {
  const fields = Object.entries(entry.changes);
  if (!fields.length) return "—";
  return h(
    "ul",
    { class: "changes" },
    ...fields.map(([name, { old, new: next }]) => h("li", {}, h("strong", {}, `${name}: `), `${showValue(old)} → ${showValue(next)}`)),
  );
}

export function historyTable(options: { caption: string; load(query: PageQuery): Promise<Page<AuditEntry>>; showRecord?: boolean }): TableControl {
  const columns: Column<AuditEntry>[] = [
    { key: "at", label: "When", sortable: true, cell: (e) => new Date(e.at).toLocaleString() },
    { key: "actor", label: "Who", sortable: true, cell: (e) => h("span", {}, e.actor_name, h("span", { class: "muted" }, ` via ${e.via}`)) },
    { key: "action", label: "Action", sortable: true, cell: (e) => e.action.replace(/_/g, " ") },
  ];
  if (options.showRecord) {
    columns.splice(2, 0, { key: "entity", label: "Record", sortable: true, cell: (e) => `${e.entity} #${e.entity_id} ${e.label}`.trim() });
  }
  columns.push({ key: "changes", label: "Changes", cell: changesCell });
  return createTable<AuditEntry>({ caption: options.caption, columns, load: options.load, sort: "-at", filterLabel: `Filter ${options.caption.toLowerCase()}`, empty: "No changes recorded." });
}
