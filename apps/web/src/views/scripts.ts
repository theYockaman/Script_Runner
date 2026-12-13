/**
 * Scripts (`#/scripts`): every script in a table (language, what it runs, schedule, next and last
 * run), and for admins a form to add one. Any signed-in user can look; only admins change or run.
 */

import { type Language, type Script, ScriptsClient, languageLabel, outcome } from "../api/scripts-api.js";
import { h } from "../shell/dom.js";
import { href } from "../shell/router.js";
import { createTable } from "../shell/table.js";
import { toast } from "../shell/toast.js";
import { isPending } from "../shell/undo.js";
import { scriptForm } from "./script-form.js";
import type { View } from "./view.js";

/** What a script runs, short: the command, or "Inline (3 lines)". */
export function source(script: Script): Node {
  if (script.code) {
    const lines = script.code.trimEnd().split("\n").length;
    return h("em", { title: script.code.slice(0, 300) }, `Inline (${lines} line${lines === 1 ? "" : "s"})`);
  }
  return h("code", {}, script.command);
}

/** The latest run in a word, linked to the script's page. */
function lastRun(script: Script): Node | string {
  if (!script.last_run) return h("span", { class: "muted" }, "Never");
  const word = outcome(script.last_run);
  return h("span", { class: word === "OK" ? "ok" : word === "Running" ? "muted" : "error", title: new Date(script.last_run.started_at).toLocaleString() }, word);
}

export const scriptsView: View = {
  title: "Scripts",
  async render({ api, user, navigate, command }) {
    const scripts = new ScriptsClient(api);
    const languages: Language[] = await scripts.languages();
    const missing = languages.filter((l) => !l.available).map((l) => l.label);
    const table = createTable<Script>({
      caption: "Scripts",
      columns: [
        { key: "name", label: "Name", sortable: true, cell: (s) => h("a", { href: href("script", { id: String(s.id) }) }, s.name) },
        { key: "language", label: "Language", cell: (s) => languageLabel(languages, s.language) },
        { key: "source", label: "Runs", cell: source },
        { key: "schedule", label: "Schedule", cell: (s) => (s.schedule ? h("code", {}, s.schedule) : h("span", { class: "muted" }, "Not scheduled")) },
        { key: "next", label: "Next run", cell: (s) => (s.next_run ? new Date(s.next_run).toLocaleString() : h("span", { class: "muted" }, s.enabled ? "—" : "Disabled")) },
        { key: "last", label: "Last run", cell: lastRun },
      ],
      // Scripts waiting to be deleted (their Undo toast is showing) are left out, and out of the count.
      load: async (query) => {
        const page = await scripts.page(query);
        const items = page.items.filter((s) => !isPending(`script:${s.id}`));
        return { ...page, items, total: page.total - (page.items.length - items.length) };
      },
      sort: "name",
      filterLabel: "Filter scripts",
      empty: user?.role === "admin" ? "No scripts yet. Add one below." : "No scripts yet. An admin can add them.",
    });
    await table.ready;

    const parts: (Node | null)[] = [
      missing.length ? h("p", { class: "muted" }, `Not installed on the server: ${missing.join(", ")}.`) : null,
      table.element,
    ];
    if (user?.role === "admin") {
      const form = scriptForm({
        languages,
        submitLabel: "Add script",
        onSubmit: async (input) => {
          const added = await scripts.add(input);
          toast("Script added", { kind: "success" });
          navigate("script", { id: String(added.id) });
        },
      });
      const add = h("details", { class: "add-script" }, h("summary", {}, "New script"), form);
      parts.unshift(add);
      command("New script", () => {
        add.open = true;
        form.querySelector<HTMLInputElement>("[name=name]")?.focus();
      }, "n");
    }
    return h("section", { class: "stack" }, ...parts);
  },
};
