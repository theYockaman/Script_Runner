/**
 * `ScriptForm`: the fields for adding or editing a script, shared by `#/scripts` and `#/scripts/:id`.
 * A script runs either its own code in a chosen language, typed here or loaded from a file, or a command / file path
 * on the server. A file can be dropped anywhere on the form: it goes into the code box to check and change, and fills
 * in the language, and the name when there is none.
 */

import { Alert, Button, Checkbox, FileUpload, Input, RadioGroup, Select, Stack, Textarea } from "@theyockaman/ui";
import { type DragEvent, type FormEvent, useState } from "react";
import type { Language, Script, ScriptIn } from "../api/scripts-api.js";
import { message } from "../shell/useLoad.js";
import { ScheduleField } from "./ScheduleField.js";
import { readScriptFile } from "./script-file.js";

const HELP =
  "From extension picks the interpreter from the file name (.sh, .py, .js, .ts, .ps1, .rb, .pl, .php). " +
  "Anything else runs as a shell command in the scripts folder.";
const MONO = { fontFamily: "var(--yk-font-mono)" };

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
    mode: initial && !initial.code ? "file" : "inline",
    command: initial?.command ?? "",
    code: initial?.code ?? "",
    schedule: initial?.schedule ?? "",
    env: initial?.env ?? "",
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
      set({ mode: "inline", code, language: language ?? "auto", ...(form.name.trim() ? {} : { name }) });
    } catch (failure) {
      set({ mode: "inline" }); // where the message shows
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
    setError(null);
    setSaving(true);
    const inline = form.mode === "inline";
    try {
      await onSubmit({
        name: form.name,
        command: inline ? "" : form.command,
        code: inline ? form.code : null,
        language: form.language === "auto" ? null : form.language,
        schedule: form.schedule.trim() || null,
        enabled: form.enabled,
        env: form.env,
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
          onChange={(mode) => set({ mode })}
          options={[{ value: "inline", label: "Type or upload code" }, { value: "file", label: "Run a command" }]}
        />
        {form.mode === "file" ? (
          <Input name="command" label="Command or file path" placeholder="e.g. backup-daily.sh or report.py --full" style={MONO} spellCheck={false} autoCapitalize="none" value={form.command} onChange={(e) => set({ command: e.target.value })} />
        ) : (
          <Stack gap={2}>
            <FileUpload compact multiple={false} files={[]} title="Drop a script file here" error={fileError ?? undefined} onAdd={(files) => void load(files[0])} />
            {loaded ? (
              <div className="app-loaded">
                <span role="status">
                  Loaded {loaded.file}.{" "}
                  {form.language === "auto" ? "Choose its language below." : chosen && !chosen.available ? `${chosen.label} isn't installed on the server, so it can't run there yet.` : "Check it, then save."}
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={undoLoad}>Undo</Button>
              </div>
            ) : null}
            <Textarea name="code" label="Code" rows={10} placeholder="Type or paste your code" style={MONO} spellCheck={false} autoCapitalize="none" value={form.code} onChange={(e) => set({ code: e.target.value })} />
          </Stack>
        )}
        <Select
          name="language"
          label="Language"
          hint={form.mode === "file" ? HELP : undefined}
          value={form.language}
          onChange={(e) => set({ language: e.target.value })}
          options={[
            { value: "auto", label: form.mode === "file" ? "From extension" : "Choose a language" },
            ...languages.map((l) => ({ value: l.id, disabled: !l.available, label: l.available ? `${l.label} (${l.extensions.join(", ")})` : `${l.label} (not installed)` })),
          ]}
        />
        <ScheduleField value={form.schedule} onChange={(schedule) => set({ schedule })} />
        <Textarea name="env" label="Environment variables (optional)" rows={3} placeholder={"API_URL=https://…\nRETRIES=3"} style={MONO} spellCheck={false} autoCapitalize="none" value={form.env} onChange={(e) => set({ env: e.target.value })} />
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
