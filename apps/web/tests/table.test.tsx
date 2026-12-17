/** `ServerTable`: the API sorts, filters and pages; the controls ask for the right page and stale answers are dropped. */

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Page, PageQuery } from "../src/api/api.js";
import { type Session, SessionContext } from "../src/shell/session.js";
import { ServerTable, type ServerTableProps } from "../src/shell/table.js";

interface Fruit {
  id: number;
  name: string;
}

const FRUIT: Fruit[] = ["fig", "apple", "kiwi", "date", "lime", "pear", "plum"].map((name, i) => ({ id: i + 1, name }));
const SESSION = { user: null, setUser: () => undefined } as unknown as Session;

/** An in-memory API: sorts by name or id, filters by name, pages; records every query. */
function api(rows: Fruit[] = FRUIT) {
  const queries: PageQuery[] = [];
  const load = async (query: PageQuery): Promise<Page<Fruit>> => {
    queries.push(query);
    const sort = query.sort ?? "id";
    const key = sort.replace(/^-/, "") as keyof Fruit;
    const found = rows.filter((r) => r.name.includes(query.q)).sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (sort.startsWith("-") ? -1 : 1));
    return { items: found.slice(query.offset, query.offset + query.limit), total: found.length, limit: query.limit, offset: query.offset, sort, q: query.q };
  };
  return { queries, load };
}

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const names = (): string[] => [...screen.getByRole("table").querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td")?.textContent ?? "");
const status = (): string => screen.getByRole("status").textContent ?? "";
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = async (name: string): Promise<void> => {
  fireEvent.click(button(name));
  await settle();
};

async function show(load: ServerTableProps<Fruit>["load"], more: Partial<ServerTableProps<Fruit>> = {}) {
  const table = (extra: Partial<ServerTableProps<Fruit>> = {}) => (
    <SessionContext.Provider value={SESSION}>
      <ServerTable<Fruit>
        caption="Fruit"
        columns={[{ key: "name", label: "Name", sortable: true, cell: (f) => f.name }, { key: "id", label: "Id", cell: (f) => f.id }]}
        load={load}
        rowKey={(f) => f.id}
        pageSize={3}
        sort="name"
        filterLabel="Filter fruit"
        empty="No fruit."
        debounceMs={200}
        {...more}
        {...extra}
      />
    </SessionContext.Provider>
  );
  const view = render(table());
  await settle();
  return { update: async (extra: Partial<ServerTableProps<Fruit>>) => { view.rerender(table(extra)); await settle(); } };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ServerTable", () => {
  it("shows the first page sorted, with a name, header state and a count", async () => {
    await show(api().load);
    expect(screen.getByRole("table", { name: "Fruit" })).toBeTruthy();
    expect(names()).toEqual(["apple", "date", "fig"]);
    expect(screen.getByRole("columnheader", { name: "Name" }).getAttribute("aria-sort")).toBe("ascending");
    expect(within(screen.getByRole("columnheader", { name: "Id" })).queryByRole("button")).toBeNull(); // not sortable
    expect(status()).toBe("1–3 of 7");
    expect(button("Previous").disabled).toBe(true);
  });

  it("reverses the sort when its header is pressed again, from the first page", async () => {
    const server = api();
    await show(server.load);
    await press("Next");
    await press("Name");
    expect(server.queries.at(-1)).toMatchObject({ sort: "-name", offset: 0 });
    expect(names()).toEqual(["plum", "pear", "lime"]);
    expect(screen.getByRole("columnheader", { name: "Name" }).getAttribute("aria-sort")).toBe("descending");
  });

  it("pages forward and back and disables the ends", async () => {
    await show(api().load);
    await press("Next");
    expect(names()).toEqual(["kiwi", "lime", "pear"]);
    await press("Next");
    expect(names()).toEqual(["plum"]);
    expect(status()).toBe("7–7 of 7");
    expect(button("Next").disabled).toBe(true);
    await press("Previous");
    expect(names()).toEqual(["kiwi", "lime", "pear"]);
  });

  it("filters after a pause in typing, or at once on Enter, back on the first page", async () => {
    const server = api();
    await show(server.load);
    await press("Next");
    const filter = screen.getByRole("searchbox", { name: "Filter fruit" });
    fireEvent.change(filter, { target: { value: "p" } });
    fireEvent.change(filter, { target: { value: "pl" } });
    expect(server.queries).toHaveLength(2); // nothing yet
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(server.queries).toHaveLength(3); // one search for both keystrokes
    expect(server.queries.at(-1)).toMatchObject({ q: "pl", offset: 0 });
    expect(names()).toEqual(["apple", "plum"]);

    fireEvent.change(filter, { target: { value: "zzz" } });
    fireEvent.keyDown(filter, { key: "Enter" });
    await settle();
    expect(names()).toEqual(["Nothing matches “zzz”."]);
    expect(status()).toBe("");
  });

  it("says when there are no rows, and shows a failed load as an alert", async () => {
    await show(api([]).load);
    expect(names()).toEqual(["No fruit."]);
    cleanup();
    await show(() => Promise.reject(new Error("API down")));
    expect(screen.getByRole("alert").textContent).toBe("API down");
  });

  it("drops a slow answer that a newer request has overtaken", async () => {
    let release: (page: Page<Fruit>) => void = () => undefined;
    const fast = api();
    let calls = 0;
    await show((query) => (++calls === 2 ? new Promise((resolve) => (release = resolve)) : fast.load(query)), { pageSize: 2 });
    fireEvent.click(button("Name")); // slow (call 2)
    fireEvent.click(button("Name")); // fast (call 3), sorts ascending again
    await settle();
    expect(names()).toEqual(["apple", "date"]);
    release({ items: [{ id: 99, name: "stale" }], total: 1, limit: 2, offset: 0, sort: "name", q: "" });
    await settle();
    expect(names()).toEqual(["apple", "date"]);
  });

  it("loads the same page again when reloadKey changes, and opens a row's details", async () => {
    const server = api();
    const table = await show(server.load, { expand: (f) => `All about ${f.name}`, expandLabel: "More" });
    await press("Next");
    await table.update({ reloadKey: 1 });
    expect(server.queries.at(-1)).toEqual(server.queries.at(-2));
    const more = screen.getAllByRole("button", { name: "More" })[0]!;
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("All about kiwi")).toBeTruthy();
  });

  it("loads itself again at the pace the rows ask for, and keeps them when that fails", async () => {
    const server = api();
    let down = false;
    const load = vi.fn((query: PageQuery) => (down ? Promise.reject(new Error("offline")) : server.load(query)));
    const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    await show(load, { refreshEvery: (rows) => (rows.length ? 1000 : null) });
    await tick(999);
    expect(load).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(load).toHaveBeenCalledTimes(2);
    down = true;
    await tick(1000);
    expect(screen.getByRole("alert").textContent).toContain("offline");
    expect(names()).toEqual(["apple", "date", "fig"]);
    down = false;
    await tick(1000); // keeps trying
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens the row openKey names, even one that arrives later", async () => {
    const table = await show(api().load, { expand: (f) => `All about ${f.name}`, openKey: null });
    expect(screen.queryByText(/^All about/)).toBeNull();
    await table.update({ openKey: 2 });
    expect(screen.getByText("All about apple")).toBeTruthy();
  });

  it("with onSelect, picks a row instead of opening it, and tells onRows what it shows", async () => {
    const picked: string[] = [];
    const shown: string[][] = [];
    const table = await show(api().load, {
      expand: (f) => `All about ${f.name}`,
      expandLabel: "More",
      selected: null,
      onSelect: (f) => picked.push(f.name),
      onRows: (rows) => shown.push(rows.map((f) => f.name)),
    });
    expect(shown).toEqual([["apple", "date", "fig"]]);
    const more = within(screen.getByRole("table")).getAllByRole("button", { name: "More" });
    fireEvent.click(more[1]!);
    expect(picked).toEqual(["date"]);
    expect(screen.queryByText(/^All about/)).toBeNull(); // shown beside the table by its owner, not under the row
    fireEvent.click(screen.getByText("fig")); // the row itself picks it too
    expect(picked).toEqual(["date", "fig"]);
    await table.update({ selected: 4 });
    expect(more[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(more[0]!.getAttribute("aria-pressed")).toBe("false");
  });
});
