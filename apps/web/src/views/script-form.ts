/**
 * `scriptForm`: the fields for adding or editing a script, shared by `#/scripts` and `#/scripts/:id`.
 * A script runs either a command / file path in the scripts folder, or inline code in a chosen
 * language; the form shows the fields for whichever source is picked.
 */

import type { Language, Script, ScriptIn } from "../api/scripts-api.js";
import { h } from "../shell/dom.js";

export interface ScriptFormOptions {
  languages: Language[];
  /** The script being edited; empty for a new one. */
  initial?: Script;
  submitLabel: string;
  /** Save; a thrown error is shown under the form. */
  onSubmit(script: ScriptIn): Promise<void>;
}

const HELP =
  "From extension picks the interpreter from the file name (.sh, .py, .js, .ts, .ps1, .rb, .pl, .php). " +
  "Anything else runs as a shell command in the scripts folder.";

export function scriptForm(options: ScriptFormOptions): HTMLFormElement {
  const initial = options.initial;
  const inline = Boolean(initial?.code);
  const name = h("input", { name: "name", required: true, placeholder: "e.g. Daily backup", "aria-label": "Name", value: initial?.name ?? "" });
  const language = h("select", { name: "language", "aria-label": "Language" },
    h("option", { value: "auto" }, "From extension"),
    ...options.languages.map((l) =>
      h("option", { value: l.id, disabled: !l.available }, l.available ? `${l.label} (${l.extensions.join(", ")})` : `${l.label} (not installed)`)),
  );
  language.value = initial?.language ?? "auto";
  const radio = (value: string, label: string, checked: boolean): HTMLElement =>
    h("label", { class: "row" }, h("input", { type: "radio", name: "mode", value, checked, onchange: () => show() }), label);
  const command = h("input", { name: "command", placeholder: "e.g. backup-daily.sh or report.py --full", "aria-label": "Command or file path", value: initial?.command ?? "" });
  const code = h("textarea", { name: "code", rows: "8", class: "code", placeholder: "print('hello from Script Runner')", "aria-label": "Code" });
  code.value = initial?.code ?? "";
  const schedule = h("input", { name: "schedule", placeholder: "e.g. 0 2 * * * (2 AM every day)", "aria-label": "Schedule (cron, optional)", value: initial?.schedule ?? "" });
  const env = h("textarea", { name: "env", rows: "3", class: "code", placeholder: "API_URL=https://…\nRETRIES=3", "aria-label": "Environment variables (optional)" });
  env.value = initial?.env ?? "";
  const enabled = h("input", { type: "checkbox", name: "enabled", checked: initial ? initial.enabled : true });
  const fileFields = h("div", { class: "stack" }, command);
  const inlineFields = h("div", { class: "stack" }, code);
  const status = h("p", { class: "error", role: "alert", hidden: true });

  const mode = (): string => form.querySelector<HTMLInputElement>("input[name=mode]:checked")?.value ?? "file";
  function show(): void {
    fileFields.hidden = mode() !== "file";
    inlineFields.hidden = mode() !== "inline";
  }

  const form = h(
    "form",
    {
      class: "stack script-form",
      onsubmit: async (event: Event) => {
        event.preventDefault();
        status.hidden = true;
        const isInline = mode() === "inline";
        try {
          await options.onSubmit({
            name: name.value,
            command: isInline ? "" : command.value,
            code: isInline ? code.value : null,
            language: language.value === "auto" ? null : language.value,
            schedule: schedule.value.trim() || null,
            enabled: enabled.checked,
            env: env.value,
          });
        } catch (error) {
          status.textContent = error instanceof Error ? error.message : String(error);
          status.hidden = false;
        }
      },
    },
    h("label", { class: "stack" }, "Name", name),
    h("label", { class: "stack" }, "Language", language, h("small", { class: "muted" }, HELP)),
    h("fieldset", { class: "row" }, h("legend", {}, "Source"), radio("file", "File path or command", !inline), radio("inline", "Inline code", inline)),
    fileFields,
    inlineFields,
    h("label", { class: "stack" }, "Schedule (cron, optional)", schedule,
      h("small", { class: "muted" }, "Five fields: minute hour day month weekday, in the server's timezone. Empty: run only when started.")),
    h("label", { class: "stack" }, "Environment variables (optional)", env),
    h("label", { class: "row" }, enabled, "Enabled (runs on its schedule)"),
    h("div", { class: "row" }, h("button", { type: "submit", class: "primary" }, options.submitLabel), status),
  );
  show();
  return form;
}
