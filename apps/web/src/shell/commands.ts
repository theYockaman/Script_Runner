/**
 * Commands: things the palette (⌘K / Ctrl+K) lists and keyboard shortcuts run.
 *
 * The shell registers the global ones (go to each page in `NAV`, open the palette, show the
 * shortcuts). A view adds its own while it is on screen with `ctx.command(label, run, keys)`;
 * they are cleared when the page changes. `keys` is "mod+k" (⌘ on a Mac, Ctrl elsewhere),
 * "?", or a single key such as "n".
 *
 * Shortcuts never fire while someone is typing in a field, or while a dialog is open.
 */

export interface Command {
  label: string;
  /** Shown beside the label in the palette, such as "Page" or "Action". */
  group: string;
  keys?: string;
  run(): void;
}

/** Whether this is a Mac, where "mod" is ⌘. */
export function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
}

/** How `keys` reads on this machine: "⌘K" or "Ctrl+K", "?", "N". */
export function formatKeys(keys: string): string {
  const parts = keys.split("+");
  const key = parts.at(-1)!.toUpperCase();
  if (!parts.includes("mod")) return key;
  return isMac() ? `⌘${key}` : `Ctrl+${key}`;
}

/** Whether `event` is `keys`. "mod" accepts ⌘ or Ctrl; plain keys need no modifier. */
export function matches(event: KeyboardEvent, keys: string): boolean {
  const parts = keys.toLowerCase().split("+");
  const key = parts.at(-1)!;
  const mod = parts.includes("mod");
  if (event.key.toLowerCase() !== key || event.altKey) return false;
  if (mod) return event.metaKey || event.ctrlKey;
  return !event.metaKey && !event.ctrlKey; // "?" is typed with Shift, so Shift is allowed
}

const TEXT_INPUTS = new Set(["text", "search", "email", "url", "password", "number", "tel", "date", "time"]);

/** Whether the key press is someone typing (in a field, or anything editable). */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && TEXT_INPUTS.has(target.type || "text");
}

/** The shell's commands: global ones, and the current page's. */
export class Commands {
  private readonly global: Command[] = [];
  private page: Command[] = [];

  addGlobal(command: Command): void {
    this.global.push(command);
  }

  addPage(command: Command): void {
    this.page.push(command);
  }

  /** Forget the page's commands (the shell does this before showing a page). */
  clearPage(): void {
    this.page = [];
  }

  all(): Command[] {
    return [...this.page, ...this.global];
  }

  /** Run the command whose keys match, unless someone is typing or a dialog is open. Returns whether one ran. */
  handle(event: KeyboardEvent): boolean {
    if (event.defaultPrevented || isTyping(event.target) || document.querySelector("dialog[open]")) return false;
    const command = this.all().find((c) => c.keys && matches(event, c.keys));
    if (!command) return false;
    event.preventDefault();
    command.run();
    return true;
  }
}
