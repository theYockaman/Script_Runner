/**
 * One script (`#/scripts/:id`): what it runs and when, its runs with their output, and its history
 * (who added and changed it, from the audit log). Admins also get Run now, an edit form and Delete;
 * Delete asks first, goes back to the list at once, and is sent a few seconds later unless undone.
 */

import { type Run, ScriptsClient, languageLabel, outcome } from "../api/scripts-api.js";
import { confirmDialog } from "../shell/dialog.js";
import { h } from "../shell/dom.js";
import { href } from "../shell/router.js";
import { createTable } from "../shell/table.js";
import { toast } from "../shell/toast.js";
import { later } from "../shell/undo.js";
import { historyTable } from "./history.js";
import { scriptForm } from "./script-form.js";
import { source } from "./scripts.js";
import type { View } from "./view.js";

/** How long a run took, such as "3 s" or "2 min 5 s"; "" while it runs. */
export function duration(run: Run): string {
  if (!run.finished_at) return "";
  const seconds = Math.max(0, Math.round((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** A run's output: stdout and stderr, each in a preformatted block (text, never HTML). */
function output(run: Run): Node {
  const block = (label: string, text: string): HTMLElement =>
    h("div", { class: "stack" }, h("strong", {}, label), h("pre", { class: "output" }, text || "(empty)"));
  return h("details", {}, h("summary", {}, "Output"), block("Standard output", run.stdout), block("Standard error", run.stderr));
}

export const scriptView: View = {
  title: "Script",
  async render({ api, params, user, navigate, refresh, command }) {
    const scripts = new ScriptsClient(api);
    const [script, languages] = await Promise.all([scripts.get(params.id ?? ""), scripts.languages()]);
    const admin = user?.role === "admin";
    const runs = createTable<Run>({
      caption: "Runs",
      columns: [
        { key: "started_at", label: "Started", sortable: true, cell: (r) => new Date(r.started_at).toLocaleString() },
        { key: "trigger", label: "How", cell: (r) => r.trigger },
        { key: "outcome", label: "Result", cell: (r) => h("span", { class: outcome(r) === "OK" ? "ok" : outcome(r) === "Running" ? "muted" : "error" }, outcome(r)) },
        { key: "duration", label: "Took", cell: duration },
        { key: "output", label: "Output", cell: output },
      ],
      load: (query) => scripts.runs(script.id, query),
      sort: "-started_at",
      filterLabel: "Filter runs",
      empty: "It hasn't run yet.",
    });
    const history = historyTable({ caption: "History", load: (query) => scripts.history(script.id, query) });
    await Promise.all([runs.ready, history.ready]);

    const row = (label: string, value: Node | string): HTMLElement => h("div", { class: "field" }, h("dt", {}, label), h("dd", {}, value));
    const facts = h(
      "dl",
      { class: "fields" },
      row("Language", languageLabel(languages, script.language)),
      row("Runs", source(script)),
      row("Schedule", script.schedule ? h("code", {}, script.schedule) : "Not scheduled"),
      row("Status", script.enabled ? "Enabled" : "Disabled"),
      row("Next run", script.next_run ? new Date(script.next_run).toLocaleString() : "—"),
      row("Variables", script.env.trim() ? `${script.env.trim().split("\n").length} set` : "None"),
    );

    const runNow = async (): Promise<void> => {
      await scripts.run(script.id);
      toast("Started. Its output appears under Runs when it finishes.", { kind: "success" });
      await runs.reload();
    };
    const actions = admin
      ? h(
          "div",
          { class: "row" },
          h("button", { class: "primary", onclick: () => void runNow() }, "Run now"),
          h("button", { class: "quiet", onclick: () => void runs.reload() }, "Refresh runs"),
          h(
            "button",
            {
              class: "danger",
              onclick: async () => {
                const sure = await confirmDialog({ title: "Delete this script?", message: `${script.name} and its run history`, confirm: "Delete", danger: true });
                if (!sure) return;
                later(`script:${script.id}`, (urgent) => scripts.delete(script.id, { keepalive: urgent }), {
                  message: `Deleted “${script.name}”`,
                  onUndo: refresh,
                });
                navigate("scripts");
              },
            },
            "Delete",
          ),
        )
      : h("div", { class: "row" }, h("button", { class: "quiet", onclick: () => void runs.reload() }, "Refresh runs"));
    if (admin) command("Run now", () => void runNow(), "r");

    const edit = admin
      ? h("details", {}, h("summary", {}, "Edit"), scriptForm({
          languages,
          initial: script,
          submitLabel: "Save",
          onSubmit: async (change) => {
            await scripts.update(script.id, change);
            toast("Saved", { kind: "success" });
            refresh();
          },
        }))
      : null;

    return h(
      "article",
      { class: "stack" },
      h("h2", {}, script.name),
      facts,
      script.code ? h("details", {}, h("summary", {}, "Code"), h("pre", { class: "output" }, script.code)) : null,
      actions,
      edit,
      runs.element,
      history.element,
      h("a", { href: href("scripts") }, "← All scripts"),
    );
  },
};
