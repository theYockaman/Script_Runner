/**
 * `openPalette`: a searchable list of commands in a modal dialog. Type to filter (every word
 * must match), Up and Down to move, Enter to run, Escape to close. It is an ARIA combobox: the
 * input owns a listbox and points at the active option, so screen readers follow along.
 */

import type { Command } from "./commands.js";
import { formatKeys } from "./commands.js";
import { h } from "./dom.js";

/** The commands whose label or group contains every word of `query`, in their order. */
export function filterCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((c) => words.every((w) => `${c.label} ${c.group}`.toLowerCase().includes(w)));
}

export function openPalette(commands: Command[]): HTMLDialogElement {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const input = h("input", {
    type: "text",
    role: "combobox",
    "aria-label": "Command",
    "aria-expanded": "true",
    "aria-controls": "palette-options",
    "aria-autocomplete": "list",
    placeholder: "Go to a page or run a command…",
    autocomplete: "off",
    spellcheck: "false",
  });
  const list = h("ul", { id: "palette-options", role: "listbox", "aria-label": "Commands" });
  const dialog = h("dialog", { class: "palette", "aria-label": "Command palette" }, input, list);
  let shown: Command[] = [];
  let active = 0;

  const render = (): void => {
    shown = filterCommands(commands, input.value);
    active = Math.min(active, Math.max(shown.length - 1, 0));
    list.replaceChildren(
      ...(shown.length
        ? shown.map((command, i) =>
            h(
              "li",
              {
                id: `palette-option-${i}`,
                role: "option",
                "aria-selected": i === active ? "true" : "false",
                onclick: () => run(i),
                onpointermove: () => select(i),
              },
              h("span", { class: "label" }, command.label),
              h("span", { class: "group muted" }, command.group),
              command.keys ? h("kbd", {}, formatKeys(command.keys)) : null,
            ),
          )
        : [h("li", { class: "muted empty" }, "No matches")]),
    );
    if (shown.length) input.setAttribute("aria-activedescendant", `palette-option-${active}`);
    else input.removeAttribute("aria-activedescendant");
  };
  const select = (i: number): void => {
    if (i === active || !shown.length) return;
    active = i;
    for (const [n, li] of [...list.children].entries()) li.setAttribute("aria-selected", n === active ? "true" : "false");
    input.setAttribute("aria-activedescendant", `palette-option-${active}`);
    list.children[active]?.scrollIntoView?.({ block: "nearest" });
  };
  const run = (i: number): void => {
    const command = shown[i];
    if (!command) return;
    dialog.close();
    command.run();
  };

  input.addEventListener("input", () => {
    active = 0;
    render();
  });
  input.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (shown.length) select((active + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(active);
    }
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    // Put focus back unless the command moved it (a field it focused, say).
    if (document.activeElement === document.body || document.activeElement === null) before?.focus();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close(); // a click on the backdrop
  });

  render();
  document.body.append(dialog);
  dialog.showModal();
  input.focus();
  return dialog;
}
