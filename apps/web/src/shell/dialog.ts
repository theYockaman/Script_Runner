/**
 * `confirmDialog`: ask before doing something, in a styled native `<dialog>`.
 *
 *   if (await confirmDialog({ title: "Delete this script?", message: script.name, confirm: "Delete", danger: true })) ...
 *
 * It opens with `showModal()`, so the rest of the page is inert and focus stays inside;
 * Escape (or Cancel) resolves false. A `danger` dialog starts focused on Cancel, so a stray
 * Enter never destroys anything. Focus goes back to where it was when it closes.
 */

import { h } from "./dom.js";

export interface ConfirmOptions {
  title: string;
  message?: string;
  /** The confirm button's label, such as "Delete" (default "OK"). */
  confirm?: string;
  cancel?: string;
  /** A destructive action: red confirm button, focus starts on Cancel. */
  danger?: boolean;
}

let counter = 0;

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  const id = `confirm-${++counter}`;
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const cancel = h("button", { type: "button", value: "cancel" }, options.cancel ?? "Cancel");
  const confirm = h("button", { type: "button", value: "confirm", class: options.danger ? "danger" : "primary" }, options.confirm ?? "OK");
  const dialog = h(
    "dialog",
    { class: "confirm", "aria-labelledby": `${id}-title`, ...(options.message ? { "aria-describedby": `${id}-message` } : {}) },
    h("h2", { id: `${id}-title` }, options.title),
    options.message ? h("p", { id: `${id}-message` }, options.message) : null,
    h("div", { class: "row actions" }, cancel, confirm),
  );
  cancel.addEventListener("click", () => dialog.close("cancel"));
  confirm.addEventListener("click", () => dialog.close("confirm"));
  document.body.append(dialog);

  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        dialog.remove();
        before?.focus();
        resolve(dialog.returnValue === "confirm");
      },
      { once: true },
    );
    dialog.showModal();
    (options.danger ? cancel : confirm).focus();
  });
}
