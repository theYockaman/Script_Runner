/**
 * `toast`: a short message in the corner that goes away by itself.
 *
 *   toast("Script added", { kind: "success" });
 *   toast("Couldn't save", { kind: "error" });
 *   toast("Script deleted", { action: { label: "Undo", run: restore }, onClose: (why) => ... });
 *
 * Toasts go into two live regions that stay on the page once made, so screen readers announce
 * them: errors in an assertive one, the rest in a polite one. The regions use `aria-live` only
 * (no `role`), so an empty one is never mistaken for a page's own alert or status. Each has a Dismiss button; the timer pauses while the pointer or focus
 * is on it. `onClose` says why it closed: "timeout", "action" or "dismiss".
 */

import { h } from "./dom.js";

export type ToastKind = "success" | "error" | "info";
export type CloseReason = "timeout" | "action" | "dismiss";

export interface ToastOptions {
  kind?: ToastKind;
  /** A button on the toast, such as Undo. Pressing it closes the toast. */
  action?: { label: string; run(): void };
  /** How long it stays, in milliseconds (default 5000). */
  timeoutMs?: number;
  onClose?(reason: CloseReason): void;
}

export interface ToastControl {
  element: HTMLElement;
  close(reason?: CloseReason): void;
}

/** The toast area, made on first use: a polite and an assertive live region. */
function regions(): { polite: HTMLElement; assertive: HTMLElement } {
  let area = document.querySelector<HTMLElement>("body > .toasts");
  if (!area) {
    area = h(
      "section",
      { class: "toasts", "aria-label": "Messages" },
      h("div", { class: "stack polite", "aria-live": "polite" }),
      h("div", { class: "stack assertive", "aria-live": "assertive" }),
    );
    document.body.append(area);
  }
  return { polite: area.querySelector<HTMLElement>(".polite")!, assertive: area.querySelector<HTMLElement>(".assertive")! };
}

export function toast(message: string, options: ToastOptions = {}): ToastControl {
  const kind = options.kind ?? "info";
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let left = options.timeoutMs ?? 5000;
  let started = 0;

  const close = (reason: CloseReason = "dismiss"): void => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    element.remove();
    options.onClose?.(reason);
  };
  const start = (): void => {
    started = Date.now();
    timer = setTimeout(() => close("timeout"), left);
  };
  const pause = (): void => {
    clearTimeout(timer);
    left = Math.max(1000, left - (Date.now() - started));
  };

  const action = options.action
    ? h("button", { type: "button", class: "action", onclick: () => { options.action!.run(); close("action"); } }, options.action.label)
    : null;
  const element = h(
    "div",
    { class: `toast ${kind}` },
    h("span", { class: "message" }, message),
    action,
    h("button", { type: "button", class: "dismiss", "aria-label": "Dismiss", onclick: () => close("dismiss") }, "×"),
  );
  let paused = 0; // pointer and focus can both hold it
  const hold = (): void => { if (paused++ === 0) pause(); };
  const release = (): void => { if (--paused === 0 && !closed) start(); };
  element.addEventListener("pointerenter", hold);
  element.addEventListener("pointerleave", release);
  element.addEventListener("focusin", hold);
  element.addEventListener("focusout", release);

  const { polite, assertive } = regions();
  (kind === "error" ? assertive : polite).append(element);
  start();
  return { element, close };
}
