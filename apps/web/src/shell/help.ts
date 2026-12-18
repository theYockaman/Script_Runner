/** `openHelp`: the keyboard shortcuts (every command that has keys), in a modal dialog. Escape or Close shuts it. */

import type { Command } from "./commands.js";
import { formatKeys } from "./commands.js";
import { h } from "./dom.js";

export function openHelp(commands: Command[]): HTMLDialogElement {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const close = h("button", { type: "button" }, "Close");
  const keyed = commands.filter((c) => c.keys);
  const dialog = h(
    "dialog",
    { class: "help", "aria-labelledby": "help-title" },
    h("h2", { id: "help-title" }, "Keyboard shortcuts"),
    h("dl", { class: "shortcuts" }, ...keyed.flatMap((c) => [h("dt", {}, h("kbd", {}, formatKeys(c.keys!))), h("dd", {}, c.label)])),
    h("p", { class: "muted" }, "Shortcuts don't work while you're typing in a field."),
    h("div", { class: "row actions" }, close),
  );
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    dialog.remove();
    before?.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
  return dialog;
}
