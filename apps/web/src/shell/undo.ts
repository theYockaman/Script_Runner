/**
 * `later`: do a destructive change a few seconds from now, with Undo in a toast until then.
 *
 *   later(`script:${script.id}`, (urgent) => scripts.delete(script.id, { keepalive: urgent }), {
 *     message: `Deleted “${script.name}”`,
 *   });
 *
 * The change is sent when the toast times out or is dismissed, or at once when the page is
 * being closed (`flushPending(true)` from main.tsx on `pagehide`; `urgent` asks for a
 * keepalive request that outlives the page). Until it is done `isPending(key)` is true, so pages
 * hide the item; `usePendingVersion()` changes whenever that answer may have, so they load again.
 * If sending fails, an error toast says so and the item comes back.
 */

import { useSyncExternalStore } from "react";
import { toast } from "./toast.js";

interface Pending {
  commit(urgent: boolean): Promise<void>;
  close(): void;
}

const pending = new Map<string, Pending>();
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version++;
  for (const listener of listeners) listener();
}

export interface LaterOptions {
  message: string;
  /** Called after Undo, or after a failed commit, if something besides `usePendingVersion` has to know. */
  onUndo?(): void;
  delayMs?: number;
}

export function later(key: string, commit: (urgent: boolean) => Promise<void>, options: LaterOptions): void {
  let sent: Promise<void> | undefined;
  const forget = (): void => {
    pending.delete(key);
    changed();
  };
  const send = async (urgent: boolean): Promise<void> => {
    try {
      await commit(urgent);
      forget();
    } catch (error) {
      forget();
      toast(`Couldn't finish: ${error instanceof Error ? error.message : String(error)}`, { kind: "error" });
      options.onUndo?.();
    }
  };
  const run = (urgent: boolean): Promise<void> => (sent ??= send(urgent)); // once, however many ways it is asked for
  const shown = toast(options.message, {
    kind: "success",
    timeoutMs: options.delayMs ?? 5000,
    action: {
      label: "Undo",
      run: () => {
        forget();
        options.onUndo?.();
      },
    },
    onClose: (reason) => {
      if (reason !== "action") void run(false);
    },
  });
  pending.set(key, { commit: run, close: () => shown.close() });
  changed();
}

/** Whether `key` is waiting to be changed, or being changed (so a page should hide it). */
export function isPending(key: string): boolean {
  return pending.has(key);
}

/** A number that changes whenever something starts or stops being pending. */
export function usePendingVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
  );
}

/** Send every waiting change now (`urgent`: the page is going away). */
export async function flushPending(urgent = false): Promise<void> {
  const all = [...pending.values()];
  const sending = all.map((p) => p.commit(urgent));
  for (const p of all) p.close();
  await Promise.all(sending);
}
