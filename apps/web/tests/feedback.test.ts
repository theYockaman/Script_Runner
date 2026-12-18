import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmDialog } from "../src/shell/dialog.js";
import { toast } from "../src/shell/toast.js";
import { flushPending, isPending, later } from "../src/shell/undo.js";

const tick = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const dialog = (): HTMLDialogElement | null => document.querySelector("dialog");
const buttonIn = (root: ParentNode, label: string): HTMLButtonElement =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label)!;
const toasts = (): string[] => [...document.querySelectorAll(".toast .message")].map((m) => m.textContent ?? "");

beforeEach(() => {
  document.body.replaceChildren();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("confirmDialog", () => {
  it("is a labelled modal; a danger dialog starts on Cancel and gives focus back", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const answer = confirmDialog({ title: "Delete this note?", message: "Milk", confirm: "Delete", danger: true });
    const open = dialog()!;
    expect(open.open).toBe(true);
    expect(document.getElementById(open.getAttribute("aria-labelledby")!)?.textContent).toBe("Delete this note?");
    expect(document.getElementById(open.getAttribute("aria-describedby")!)?.textContent).toBe("Milk");
    expect(document.activeElement?.textContent).toBe("Cancel");
    expect(buttonIn(open, "Delete").className).toBe("danger");
    buttonIn(open, "Delete").click();
    expect(await answer).toBe(true);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("Cancel and Escape both answer no", async () => {
    const first = confirmDialog({ title: "Sure?" });
    expect(document.activeElement?.textContent).toBe("OK"); // not dangerous: focus the action
    buttonIn(dialog()!, "Cancel").click();
    expect(await first).toBe(false);

    const second = confirmDialog({ title: "Sure?" });
    // Escape: the browser fires `cancel`, then closes the dialog with no return value.
    dialog()!.dispatchEvent(new Event("cancel"));
    dialog()!.close();
    expect(await second).toBe(false);
  });
});

describe("toast", () => {
  it("announces success politely and errors assertively, and goes away on its own", () => {
    const closed: string[] = [];
    toast("Saved", { kind: "success", onClose: (why) => closed.push(why) });
    toast("Broke", { kind: "error" });
    expect(document.querySelector(".toasts [aria-live=polite]")?.textContent).toContain("Saved");
    expect(document.querySelector(".toasts [aria-live=assertive]")?.textContent).toContain("Broke");
    expect(document.querySelector(".toasts [role]")).toBeNull(); // never confused with a page's own alert
    vi.advanceTimersByTime(5000);
    expect(toasts()).toEqual([]);
    expect(closed).toEqual(["timeout"]);
  });

  it("runs its action, can be dismissed, and waits while hovered or focused", () => {
    const events: string[] = [];
    const undo = toast("Deleted", { action: { label: "Undo", run: () => events.push("undo") }, onClose: (why) => events.push(why) });
    buttonIn(undo.element, "Undo").click();
    expect(events).toEqual(["undo", "action"]);

    const held = toast("Held", { timeoutMs: 2000, onClose: (why) => events.push(why) });
    held.element.dispatchEvent(new Event("focusin"));
    vi.advanceTimersByTime(10_000);
    expect(toasts()).toEqual(["Held"]); // still there while focused
    held.element.dispatchEvent(new Event("focusout"));
    vi.advanceTimersByTime(2000);
    expect(toasts()).toEqual([]);

    toast("Bye", { onClose: (why) => events.push(why) }).element.querySelector<HTMLButtonElement>("[aria-label=Dismiss]")!.click();
    expect(events.slice(2)).toEqual(["timeout", "dismiss"]);
  });
});

describe("later", () => {
  it("sends the change when the toast times out, and is pending until then", async () => {
    const sent: boolean[] = [];
    later("note:1", async (urgent) => void sent.push(urgent), { message: "Deleted “Milk”" });
    expect(isPending("note:1")).toBe(true);
    expect(toasts()).toEqual(["Deleted “Milk”"]);
    vi.advanceTimersByTime(5000);
    await tick();
    expect(sent).toEqual([false]);
    expect(isPending("note:1")).toBe(false);
  });

  it("Undo cancels it and puts the item back; Dismiss sends it at once", async () => {
    const sent: string[] = [];
    let restored = 0;
    later("note:2", async () => void sent.push("2"), { message: "Deleted", onUndo: () => restored++ });
    buttonIn(document, "Undo").click();
    vi.advanceTimersByTime(10_000);
    await tick();
    expect(sent).toEqual([]);
    expect(restored).toBe(1);
    expect(isPending("note:2")).toBe(false);

    later("note:3", async () => void sent.push("3"), { message: "Deleted" });
    document.querySelector<HTMLButtonElement>("[aria-label=Dismiss]")!.click();
    await tick();
    expect(sent).toEqual(["3"]);
  });

  it("sends everything at once (keepalive) when the page goes away, and only once", async () => {
    const sent: string[] = [];
    later("a", async (urgent) => void sent.push(`a ${urgent}`), { message: "A" });
    later("b", async (urgent) => void sent.push(`b ${urgent}`), { message: "B" });
    await flushPending(true);
    vi.advanceTimersByTime(10_000);
    await tick();
    expect(sent).toEqual(["a true", "b true"]);
    expect(toasts()).toEqual([]);
  });

  it("says so and puts the item back when sending fails", async () => {
    let restored = 0;
    later("note:4", () => Promise.reject(new Error("API down")), { message: "Deleted", onUndo: () => restored++ });
    vi.advanceTimersByTime(5000);
    await tick();
    expect(document.querySelector(".toasts [aria-live=assertive]")?.textContent).toContain("Couldn't finish: API down");
    expect(restored).toBe(1);
  });
});
