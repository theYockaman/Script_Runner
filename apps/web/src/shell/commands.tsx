/**
 * Commands: things the palette (⌘K / Ctrl+K) lists and keyboard shortcuts run.
 *
 * `App` has the ones that work everywhere (go to each page, the palette, the shortcuts). A page adds its own while
 * it is on screen with `useCommand("New script", run, "n")`. Shortcuts never fire while someone is typing in a
 * field (the kit's `useHotkeys` sees to that) or while a dialog is open.
 */

import { useHotkeys } from "@theyockaman/ui";
import { createContext, useContext, useEffect, useLayoutEffect, useRef } from "react";

export interface PageCommand {
  label: string;
  /** A single key such as "n". */
  keys?: string;
  run(): void;
}

/** Adds a command for as long as the page shows it; returns how to take it away. */
export type Register = (command: PageCommand) => () => void;

export const CommandsContext = createContext<Register>(() => () => undefined);

/** Offer an action in the palette (and as a shortcut) while this page is shown. Does nothing when `enabled` is false. */
export function useCommand(label: string, run: () => void, keys?: string, enabled = true): void {
  const register = useContext(CommandsContext);
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!enabled) return undefined;
    return register({ label, keys, run: () => latest.current() });
  }, [register, label, keys, enabled]);
}

/** Run the command whose key is pressed, unless a dialog is open. */
export function useShortcuts(commands: readonly PageCommand[]): void {
  const keyed = commands.filter((c) => c.keys);
  useHotkeys(Object.fromEntries(keyed.map((c) => [c.keys!, () => {
    if (!document.querySelector('[role="dialog"]')) c.run();
  }])));
}

/**
 * Keyboard focus for the kit's palette: into its search box the moment it opens (the kit waits a tick, which loses
 * keys typed straight after ⌘K), and back to where it was once it closes (the kit leaves it nowhere).
 */
export function usePaletteFocus(open: boolean): void {
  useLayoutEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    document.querySelector<HTMLElement>('[role="dialog"] [role="combobox"]')?.focus();
    return () => {
      if (document.activeElement === document.body && before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [open]);
}

/** How `keys` reads on this machine: "⌘K" or "Ctrl+K", "?", "N". */
export function formatKeys(keys: string): string {
  const parts = keys.split("+");
  const key = parts.at(-1)!.toUpperCase();
  if (!parts.includes("mod")) return key;
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? `⌘${key}` : `Ctrl+${key}`;
}
