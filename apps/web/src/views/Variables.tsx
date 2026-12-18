/**
 * A script's variables, which it reads from its environment: `VariableFields` (a name and a value each, used by the New
 * script form too) and `VariablesTab`, where admins change them on the script's page. Secret-looking values are hidden
 * until asked for. `KEY=VALUE` lines pasted into a name become rows.
 */

import { Alert, Button, Card, IconButton, Input, PasswordInput, Stack } from "@theyockaman/ui";
import { type FormEvent, useState } from "react";
import type { Script } from "../api/scripts-api.js";
import { message } from "../shell/useLoad.js";
import { type Variable, isSecret, newVariable, parseVariables, pasteVariables, variablesProblem, variablesText } from "./env-text.js";

const MONO = { fontFamily: "var(--yk-font-mono)" };
const PLAIN = { style: MONO, spellCheck: false, autoCapitalize: "none", autoCorrect: "off" };

/** How a script reads a variable called NAME, by language. */
const READ: Record<string, string> = {
  bash: "$NAME", python: 'os.environ["NAME"]', node: "process.env.NAME", typescript: "process.env.NAME",
  powershell: "$env:NAME", ruby: 'ENV["NAME"]', perl: "$ENV{NAME}", php: 'getenv("NAME")',
};

export function VariableFields({ value, onChange }: { value: Variable[]; onChange(value: Variable[]): void }) {
  const [added, setAdded] = useState<number | null>(null); // the row just added, which takes the focus
  const set = (id: number, change: Partial<Variable>): void => onChange(value.map((v) => (v.id === id ? { ...v, ...change } : v)));
  const add = (): void => {
    const row = newVariable();
    setAdded(row.id);
    onChange([...value, row]);
  };
  return (
    <Stack gap={3}>
      {value.filter((v) => v.line === undefined).map((v) => {
        const label = v.name.trim() || "new variable";
        const Value = isSecret(v) ? PasswordInput : Input;
        return (
          <div key={v.id} className="app-variable">
            <Input
              {...PLAIN}
              aria-label={`Name of ${label}`}
              placeholder="NAME"
              autoComplete="off"
              autoFocus={v.id === added}
              value={v.name}
              onChange={(e) => set(v.id, { name: e.target.value })}
              onPaste={(e) => {
                const text = e.clipboardData.getData("text");
                if (!parseVariables(text).some((p) => p.line === undefined)) return;
                e.preventDefault();
                onChange(pasteVariables(value, v.id, text));
              }}
            />
            <Value {...PLAIN} aria-label={`Value of ${label}`} placeholder="Empty" autoComplete={isSecret(v) ? "new-password" : "off"} value={v.value} onChange={(e) => set(v.id, { value: e.target.value })} />
            <IconButton type="button" icon="trash" label={`Remove ${label}`} onClick={() => onChange(value.filter((other) => other.id !== v.id))} />
          </div>
        );
      })}
      <div><Button type="button" size="sm" leftIcon="plus" onClick={add}>Add variable</Button></div>
    </Stack>
  );
}

export interface VariablesTabProps {
  script: Script;
  /** Whether this person may change them. */
  admin: boolean;
  /** Edits not saved yet, kept by the page so another tab doesn't lose them; null when there are none. */
  draft: Variable[] | null;
  onDraft(draft: Variable[] | null): void;
  /** Save; a thrown error is shown here. */
  onSave(env: string): Promise<void>;
}

/** Whether a draft differs from what the script has. */
export const unsaved = (script: Script, draft: Variable[] | null): boolean => draft !== null && variablesText(draft) !== variablesText(parseVariables(script.env));

export function VariablesTab({ script, admin, draft, onDraft, onSave }: VariablesTabProps) {
  const [saved, setSaved] = useState(() => ({ env: script.env, rows: parseVariables(script.env) }));
  if (saved.env !== script.env) setSaved({ env: script.env, rows: parseVariables(script.env) });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rows = draft ?? saved.rows;
  const changed = unsaved(script, draft);
  const shown = rows.filter((v) => v.line === undefined);
  const how = READ[script.language ?? ""];

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (saving || !changed) return;
    const problem = variablesProblem(rows);
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await onSave(variablesText(rows));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <form onSubmit={(event) => void submit(event)} aria-label="Variables">
        <Stack gap={4}>
          <span className="app-muted">
            The script reads these from its environment{how ? <>, as <code>{how}</code></> : null}. They're stored as plain text, and anyone who can sign in here can read them.
          </span>
          {admin ? <VariableFields value={rows} onChange={onDraft} /> : shown.length ? <ul className="app-changes">{shown.map((v) => <li key={v.id}><code>{v.name}</code>{v.value ? "" : " (empty)"}</li>)}</ul> : <span>None.</span>}
          {error ? <Alert variant="danger">{error}</Alert> : null}
          {admin ? (
            <Stack direction="row" gap={2} justify="flex-end">
              {changed ? <Button type="button" variant="ghost" onClick={() => { onDraft(null); setError(null); }}>Discard changes</Button> : null}
              <Button type="submit" variant="primary" loading={saving} disabled={!changed}>Save variables</Button>
            </Stack>
          ) : null}
        </Stack>
      </form>
    </Card>
  );
}
