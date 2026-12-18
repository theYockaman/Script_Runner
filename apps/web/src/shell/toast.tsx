/**
 * `toast`: a short message in the corner that goes away by itself, drawn with the kit's `Toast`.
 *
 *   toast("Script added", { kind: "success" });
 *   toast("Script deleted", { action: { label: "Undo", run: restore }, onClose: (why) => ... });
 *
 * The kit's own `ToastProvider` doesn't say when a toast closes, and Undo depends on it (`undo.ts` sends the delete
 * then), so the list lives here and `<ToastArea>` (once, in `App`) shows it. `onClose` gets "action" when the
 * toast's button was pressed, else "closed" (time ran out, or Dismiss). The timer waits while the pointer or the
 * keyboard focus is on the toast.
 */

import { Toast, type ToastItem } from "@theyockaman/ui";
import { useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

export type ToastKind = "success" | "error" | "info";
export type CloseReason = "closed" | "action";

export interface ToastOptions {
  kind?: ToastKind;
  /** A button on the toast, such as Undo. Pressing it closes the toast. */
  action?: { label: string; run(): void };
  /** How long it stays, in milliseconds (default 5000). */
  timeoutMs?: number;
  onClose?(reason: CloseReason): void;
}

export interface ToastControl {
  close(reason?: CloseReason): void;
}

interface Shown {
  id: string;
  message: string;
  options: ToastOptions;
  close(reason?: CloseReason): void;
}

let shown: readonly Shown[] = [];
let counter = 0;
const listeners = new Set<() => void>();

function change(next: readonly Shown[]): void {
  shown = next;
  for (const listener of listeners) listener();
}

export function toast(message: string, options: ToastOptions = {}): ToastControl {
  const id = `toast-${++counter}`;
  const close = (reason: CloseReason = "closed"): void => {
    if (!shown.some((t) => t.id === id)) return;
    change(shown.filter((t) => t.id !== id));
    options.onClose?.(reason);
  };
  change([...shown, { id, message, options, close }]);
  return { close };
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The corner every toast shows in. Render it once. */
export function ToastArea() {
  const items = useSyncExternalStore(subscribe, () => shown);
  return createPortal(
    <section className="app-toasts" aria-label="Messages">
      {items.map((item) => <Row key={item.id} item={item} />)}
    </section>,
    document.body,
  );
}

const TONES = { success: "success", error: "danger", info: "info" } as const;

function Row({ item }: { item: Shown }) {
  const [focused, setFocused] = useState(false); // the kit waits for the pointer; this waits for the keyboard
  const { id, message, options, close } = item;
  const kit = useMemo<ToastItem>(() => ({
    id,
    title: message,
    tone: TONES[options.kind ?? "info"],
    duration: focused ? 0 : (options.timeoutMs ?? 5000),
    action: options.action && {
      label: options.action.label,
      onClick: () => {
        options.action!.run();
        close("action");
      },
    },
  }), [id, message, options, close, focused]);
  const onClose = useMemo(() => () => close("closed"), [close]);
  return (
    <div className="toast" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <Toast item={kit} onClose={onClose} />
    </div>
  );
}
