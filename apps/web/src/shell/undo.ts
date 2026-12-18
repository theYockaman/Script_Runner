/**
 * `later`: do a destructive change a few seconds from now, with Undo in a toast until then.
 *
 *   later(`script:${script.id}`, (urgent) => scripts.delete(script.id, { keepalive: urgent }), {
 *     message: `Deleted “${script.name}”`, onUndo: refresh,
 *   });
 *
 * The change is sent when the toast times out or is dismissed, or at once when the page is
 * being closed (`flushPending(true)` from main.ts on `pagehide`; `urgent` asks for a
 * keepalive request that outlives the page). Until then `isPending(key)` is true, so views
 * hide the item. If sending fails, an error toast says so and `onUndo` puts it back.
 */

import { toast } from "./toast.js";

interface Pending {
  commit(urgent: boolean): Promise<void>;
  close(): void;
}

const pending = new Map<string, Pending>();

export interface LaterOptions {
  message: string;
  /** Called after Undo, or after a failed commit, to show the item again (usually the view's `refresh`). */
  onUndo?(): void;
  delayMs?: number;
}

export function later(key: string, commit: (urgent: boolean) => Promise<void>, options: LaterOptions): void {
  const run = async (urgent: boolean): Promise<void> => {
    if (!pending.delete(key)) return;
    try {
      await commit(urgent);
    } catch (error) {
      toast(`Couldn't finish: ${error instanceof Error ? error.message : String(error)}`, { kind: "error" });
      options.onUndo?.();
    }
  };
  const shown = toast(options.message, {
    kind: "success",
    timeoutMs: options.delayMs ?? 5000,
    action: {
      label: "Undo",
      run: () => {
        pending.delete(key);
        options.onUndo?.();
      },
    },
    onClose: (reason) => {
      if (reason !== "action") void run(false);
    },
  });
  pending.set(key, { commit: run, close: () => shown.close("timeout") });
}

/** Whether `key` is waiting to be changed (so a view should hide it). */
export function isPending(key: string): boolean {
  return pending.has(key);
}

/** Send every waiting change now (`urgent`: the page is going away). */
export async function flushPending(urgent = false): Promise<void> {
  const all = [...pending.values()];
  await Promise.all(all.map((p) => p.commit(urgent)));
  for (const p of all) p.close();
}
