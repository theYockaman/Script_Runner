/**
 * `HistoryTable`: audit entries in a `ServerTable`, for a record's own history (the script page) and for the whole
 * log (`#/audit`). Each entry is a line: when, who, and what changed in a few words ("Code +18 −3 · Turned on").
 * Details opens the rest: the lines of code that changed, and other values before and after.
 */

import { memo, useMemo } from "react";
import type { Page, PageQuery } from "../api/api.js";
import type { AuditEntry } from "../api/audit-api.js";
import { inWords } from "../shell/schedule.js";
import { type Column, ServerTable } from "../shell/table.js";
import { Ago, TwoLines, when } from "../shell/ui.js";
import { type LineDiff, lineDiff } from "./line-diff.js";

/** How a stored value reads: "—" for none, lists and text as they are, anything else as JSON. */
export function showValue(value: unknown): string {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "yes" : "no";
  return typeof value === "string" ? value : JSON.stringify(value);
}

const NAMES: Record<string, string> = { env_names: "Variables", env_changed: "Variables changed", enabled: "Runs on its schedule" };
const title = (text: string): string => (text.charAt(0).toUpperCase() + text.slice(1)).replace(/_/g, " ");
const short = (text: string): string => (text.length > 60 ? `${text.slice(0, 59)}…` : text);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const size = ({ added, removed }: LineDiff): string => [added ? `+${added}` : "", removed ? `−${removed}` : ""].filter(Boolean).join(" ") || "spacing only";

/** One change in a few words. */
function inBrief(field: string, old: unknown, next: unknown): string {
  if (field === "code" && old && next) return `Code ${size(lineDiff(text(old), text(next)))}`;
  if (field === "code") return next ? "Code added" : "Code removed";
  if (field === "enabled") return next ? "Turned on" : "Turned off";
  if (field === "env_changed") return `Variables: ${short(showValue(next))}`;
  if (field === "schedule") return next ? `Schedule: ${inWords(text(next)) ?? text(next)}` : "Schedule removed";
  if (field === "name" && old && next) return `Renamed to ${short(text(next))}`;
  return `${NAMES[field] ?? title(field)}: ${short(showValue(next))}`;
}

/** An entry's fields, without the list of variables when it also says which ones changed. */
const fieldsOf = ({ changes }: AuditEntry) => Object.entries(changes).filter(([name]) => name !== "env_names" || !changes.env_changed);

/** What an entry did, in a line. One that added or removed something says only that: its values are in Details. */
export function summary(entry: AuditEntry): string {
  if (entry.action !== "changed") return title(entry.action);
  return fieldsOf(entry).map(([name, { old, new: next }]) => inBrief(name, old, next)).join(" · ") || "Changed";
}

function CodeDiff({ old, next }: { old: string; next: string }) {
  const { lines } = useMemo(() => lineDiff(old, next), [old, next]);
  return (
    <pre className="app-diff" tabIndex={0} aria-label="Code changes">
      {lines.map((line, at) => (
        <span key={at} className={`app-diff-${line.kind}`}>{line.kind === "gap" ? `⋯ ${line.text}` : `${line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "} ${line.text}`}{"\n"}</span>
      ))}
    </pre>
  );
}

/** Everything an entry keeps, with each value before and after. */
const Details = memo(function Details({ entry }: { entry: AuditEntry }) {
  const fields = fieldsOf(entry);
  const other = fields.filter(([name]) => name !== "code");
  const code = entry.changes.code;
  const both = entry.action === "changed";
  return (
    <div className="app-history">
      <span className="app-muted">{when(entry.at)}, {entry.actor_name} via {entry.via}</span>
      {fields.length ? null : <span>No values are kept for this one.</span>}
      {other.length ? (
        <dl>
          {other.map(([name, { old, new: next }]) => (
            <div key={name}>
              <dt>{NAMES[name] ?? title(name)}</dt>
              <dd>{both && name !== "env_changed" ? `${showValue(old)} → ${showValue(next)}` : showValue(next ?? old)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {code ? <CodeDiff old={text(code.old)} next={text(code.new)} /> : null}
    </div>
  );
});

export function HistoryTable(props: { caption: string; load(query: PageQuery): Promise<Page<AuditEntry>>; showRecord?: boolean; reloadKey?: unknown }) {
  const columns: Column<AuditEntry>[] = [
    { key: "at", label: "When", sortable: true, cell: (e) => <Ago at={e.at} /> },
    { key: "actor", label: "Who", sortable: true, cell: (e) => e.actor_name },
    ...(props.showRecord ? [{ key: "entity", label: "Record", sortable: true, cell: (e: AuditEntry) => <TwoLines top={e.label || `#${e.entity_id}`} bottom={`${e.entity} #${e.entity_id}`} /> }] : []),
    { key: "action", label: "What", sortable: true, cell: (e) => <span className="app-brief">{summary(e)}</span> },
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
      expandLabel="Details"
      expand={(e) => <Details entry={e} />}
      reloadKey={props.reloadKey}
    />
  );
}
