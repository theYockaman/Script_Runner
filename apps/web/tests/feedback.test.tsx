/** Confirm, toasts and Undo: what asks first, what goes away by itself, and when a delete is really sent. */

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ConfirmOptions, ConfirmProvider, useConfirm } from "../src/shell/confirm.js";
import { ToastArea, toast } from "../src/shell/toast.js";
import { flushPending, isPending, later } from "../src/shell/undo.js";

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const toasts = (): string[] => [...document.querySelectorAll(".toast")].map((t) => t.textContent ?? "");
/** Show a toast, or start a change, the way a page would. */
const run = (work: () => void) => act(async () => work());

afterEach(cleanup);

describe("useConfirm", () => {
  const answers: boolean[] = [];
  function Asker(options: ConfirmOptions) {
    const confirm = useConfirm();
    return <button type="button" onClick={() => void confirm(options).then((answer) => answers.push(answer))}>Ask</button>;
  }
  beforeEach(() => void (answers.length = 0));
  const ask = async (options: ConfirmOptions): Promise<void> => {
    render(<ConfirmProvider><Asker {...options} /></ConfirmProvider>);
    button("Ask").focus();
    fireEvent.click(button("Ask"));
    await screen.findByRole("dialog", { name: options.title });
  };

  it("is a labelled dialog; a destructive one starts on Cancel and gives focus back", async () => {
    await ask({ title: "Delete this script?", description: "Backup", confirmLabel: "Delete", destructive: true });
    expect(screen.getByRole("dialog").textContent).toContain("Backup");
    await waitFor(() => expect(document.activeElement).toBe(button("Cancel")));
    fireEvent.click(button("Delete"));
    await waitFor(() => expect(answers).toEqual([true]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button("Ask"));
  });

  it("Cancel and Escape both answer no", async () => {
    await ask({ title: "Sure?" });
    await waitFor(() => expect(document.activeElement).toBe(button("OK"))); // nothing is destroyed: focus the action
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(answers).toEqual([false]));
    fireEvent.click(button("Ask"));
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(answers).toEqual([false, false]));
  });
});

describe("toasts and Undo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    render(<ToastArea />);
  });
  afterEach(async () => {
    await act(() => flushPending());
    await wait(20_000);
    vi.useRealTimers();
  });

  it("announces success politely and errors as alerts, and goes away on its own", async () => {
    const closed: string[] = [];
    await run(() => {
      toast("Saved", { kind: "success", onClose: (why) => closed.push(why) });
      toast("Broke", { kind: "error" });
    });
    expect(screen.getByRole("status").textContent).toContain("Saved");
    expect(screen.getByRole("alert").textContent).toContain("Broke");
    await wait(5000);
    expect(toasts()).toEqual([]);
    expect(closed).toEqual(["closed"]);
  });

  it("runs its action once, and waits while the keyboard is on it", async () => {
    const events: string[] = [];
    await run(() => void toast("Deleted", { action: { label: "Undo", run: () => events.push("undo") }, onClose: (why) => events.push(why) }));
    fireEvent.click(button("Undo"));
    expect(events).toEqual(["undo", "action"]);

    await run(() => void toast("Held", { timeoutMs: 2000, onClose: (why) => events.push(why) }));
    fireEvent.focus(button(/^Dismiss/));
    await wait(10_000);
    expect(toasts()).toEqual(["Held"]);
    fireEvent.blur(button(/^Dismiss/));
    await wait(2000);
    expect(toasts()).toEqual([]);
    expect(events).toEqual(["undo", "action", "closed"]);
  });

  it("sends a change when its toast times out, and it is pending until that is done", async () => {
    let finish: () => void = () => undefined;
    const sent: boolean[] = [];
    await run(() => later("script:1", (urgent) => new Promise((resolve) => { sent.push(urgent); finish = resolve; }), { message: "Deleted “Backup”" }));
    expect(isPending("script:1")).toBe(true);
    expect(toasts()[0]).toContain("Deleted “Backup”");
    await wait(5000);
    expect(sent).toEqual([false]);
    expect(isPending("script:1")).toBe(true); // asked for, not answered: still hidden
    await run(finish);
    expect(isPending("script:1")).toBe(false);
  });

  it("Undo cancels it; Dismiss sends it at once", async () => {
    const sent: string[] = [];
    let restored = 0;
    await run(() => later("script:2", async () => void sent.push("2"), { message: "Deleted", onUndo: () => restored++ }));
    fireEvent.click(button("Undo"));
    await wait(10_000);
    expect(sent).toEqual([]);
    expect(restored).toBe(1);
    expect(isPending("script:2")).toBe(false);

    await run(() => later("script:3", async () => void sent.push("3"), { message: "Deleted" }));
    fireEvent.click(button(/^Dismiss/));
    await wait(0);
    expect(sent).toEqual(["3"]);
  });

  it("sends everything at once (keepalive) when the page goes away, and only once", async () => {
    const sent: string[] = [];
    await run(() => {
      later("a", async (urgent) => void sent.push(`a ${urgent}`), { message: "A" });
      later("b", async (urgent) => void sent.push(`b ${urgent}`), { message: "B" });
    });
    await act(() => flushPending(true));
    await wait(10_000);
    expect(sent).toEqual(["a true", "b true"]);
    expect(toasts()).toEqual([]);
  });

  it("says so and puts the item back when sending fails", async () => {
    let restored = 0;
    await run(() => later("script:4", () => Promise.reject(new Error("API down")), { message: "Deleted", onUndo: () => restored++ }));
    await wait(5000);
    expect(screen.getByRole("alert").textContent).toContain("Couldn't finish: API down");
    expect(restored).toBe(1);
    expect(isPending("script:4")).toBe(false);
  });
});
