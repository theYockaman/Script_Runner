/**
 * `ScriptForm`: the fields for adding or editing a script, shared by `#/scripts` and `#/scripts/:id`.
 * A script is its own code in a chosen language, loaded from a file or typed here. A file can be dropped anywhere on
 * the form: it goes into the code box to check and change, and fills in the language, and the name when there is none.
 * A script that runs a command on the server (added through the API, or imported) can still be edited as one; that
 * choice shows only for those. A new script's variables are set here too; later, on its page's Variables tab.
 */

import { Alert, Button, Checkbox, FileUpload, Input, RadioGroup, Select, Stack, Textarea } from "@theyockaman/ui";
import { type DragEvent, type FormEvent, useState } from "react";
import type { Language, Script, ScriptIn } from "../api/scripts-api.js";
import { message } from "../shell/useLoad.js";
import { ScheduleField } from "./ScheduleField.js";
import { readScriptFile } from "./script-file.js";
import { VariableFields } from "./Variables.js";
import { type Variable, variablesProblem, variablesText } from "./env-text.js";

const HELP =
  "From extension picks the interpreter from the file name (.sh, .py, .js, .ts, .ps1, .rb, .pl, .php). " +
  "Anything else runs as a shell command in the scripts folder.";
const MONO = { fontFamily: "var(--yk-font-mono)" };

/** Where the script comes from: a file picked here, code typed here, or a command on the server. */
type Mode = "upload" | "type" | "command";

export interface ScriptFormProps {
  languages: Language[];
  /** The script being edited; empty for a new one. */
  initial?: Script;
  submitLabel: string;
  /** Save; a thrown error is shown under the form. */
  onSubmit(script: ScriptIn): Promise<void>;
  onCancel(): void;
}

export function ScriptForm({ languages, initial, submitLabel, onSubmit, onCancel }: ScriptFormProps) {
  const [form, setForm] = useState({
    name: initial?.name ?? "",
    language: initial?.language ?? "auto",
    mode: (!initial ? "upload" : initial.code ? "type" : "command") as Mode,
    command: initial?.command ?? "",
    code: initial?.code ?? "",
    schedule: initial?.schedule ?? "",
    variables: [] as Variable[],
    enabled: initial?.enabled ?? true,
  });
  const set = (change: Partial<typeof form>): void => setForm((old) => ({ ...old, ...change }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState<{ file: string; before: typeof form } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  async function load(file: File | undefined): Promise<void> {
    if (!file) return;
    setFileError(null);
    try {
      const { code, language, name } = await readScriptFile(file, languages);
      setLoaded({ file: file.name, before: form });
      set({ mode: "upload", code, language: language ?? "auto", ...(form.name.trim() ? {} : { name }) });
    } catch (failure) {
      set({ mode: "upload" }); // where the message shows
      setFileError(message(failure));
    }
  }

  /** Take a file dropped beside the drop zone too: the browser would open it and leave the page. */
  function drop(event: DragEvent): void {
    if (event.defaultPrevented || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (event.type === "drop") void load(event.dataTransfer.files[0]);
  }

  function undoLoad(): void {
    if (loaded) set({ mode: loaded.before.mode, code: loaded.before.code, language: loaded.before.language, name: loaded.before.name });
    setLoaded(null);
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (saving) return;
    const inline = form.mode !== "command";
    if (inline && !form.code.trim()) return setError(form.mode === "upload" ? "Choose a file first, or type the code instead." : "Type the code to run.");
    if (inline && form.language === "auto") return setError("Choose the code's language.");
    const problem = variablesProblem(form.variables);
    if (problem) return setError(problem);
    setError(null);
    setSaving(true);
    try {
      await onSubmit({
        name: form.name,
        command: inline ? "" : form.command,
        code: inline ? form.code : null,
        language: form.language === "auto" ? null : form.language,
        schedule: form.schedule.trim() || null,
        enabled: form.enabled,
        ...(initial ? {} : { env: variablesText(form.variables) }),
      });
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }

  const chosen = languages.find((l) => l.id === form.language);
  return (
    <form onSubmit={(event) => void submit(event)} aria-label={submitLabel} onDragOver={drop} onDrop={drop}>
      <Stack gap={4}>
        <Input data-autofocus name="name" label="Name" required placeholder="e.g. Daily backup" value={form.name} onChange={(e) => set({ name: e.target.value })} />
        <RadioGroup
          label="Source"
          name="mode"
          orientation="horizontal"
          value={form.mode}
          onChange={(mode) => set({ mode: mode as Mode })}
          options={[
            { value: "upload", label: "Upload a file" },
            { value: "type", label: "Type code" },
            ...(initial?.command ? [{ value: "command", label: "Command on the server" }] : []),
          ]}
        />
        {form.mode === "command" ? (
          <Input name="command" label="Command or file path" placeholder="e.g. backup-daily.sh or report.py --full" style={MONO} spellCheck={false} autoCapitalize="none" value={form.command} onChange={(e) => set({ command: e.target.value })} />
        ) : (
          <Stack gap={2}>
            {form.mode === "upload" ? <FileUpload compact multiple={false} files={[]} title="Drop a script file here" error={fileError ?? undefined} onAdd={(files) => void load(files[0])} /> : null}
            {form.mode === "upload" && loaded ? (
              <div className="app-loaded">
                <span role="status">
                  Loaded {loaded.file}.{" "}
                  {form.language === "auto" ? "Choose its language below." : chosen && !chosen.available ? `${chosen.label} isn't installed on the server, so it can't run there yet.` : "Check it, then save."}
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={undoLoad}>Undo</Button>
              </div>
            ) : null}
            {form.mode === "type" || loaded || form.code ? <Textarea name="code" label="Code" rows={10} placeholder="Type or paste your code" style={MONO} spellCheck={false} autoCapitalize="none" value={form.code} onChange={(e) => set({ code: e.target.value })} /> : null}
          </Stack>
        )}
        <Select
          name="language"
          label="Language"
          hint={form.mode === "command" ? HELP : undefined}
          value={form.language}
          onChange={(e) => set({ language: e.target.value })}
          options={[
            { value: "auto", label: form.mode === "command" ? "From extension" : "Choose a language" },
            ...languages.map((l) => ({ value: l.id, disabled: !l.available, label: l.available ? `${l.label} (${l.extensions.join(", ")})` : `${l.label} (not installed)` })),
          ]}
        />
        <ScheduleField value={form.schedule} onChange={(schedule) => set({ schedule })} />
        {initial ? null : (
          <fieldset className="app-fieldset">
            <legend>Variables (optional)</legend>
            <VariableFields value={form.variables} onChange={(variables) => set({ variables })} />
          </fieldset>
        )}
        {form.schedule.trim() ? <Checkbox name="enabled" label="Enabled (runs on its schedule)" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> : null}
        {error ? <Alert variant="danger">{error}</Alert> : null}
        <Stack direction="row" gap={2} justify="flex-end">
          <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button type="submit" variant="primary" loading={saving}>{submitLabel}</Button>
        </Stack>
      </Stack>
    </form>
  );
}
