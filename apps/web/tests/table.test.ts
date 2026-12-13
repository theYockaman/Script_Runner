import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Page, PageQuery } from "../src/api/api.js";
import { type TableControl, createTable } from "../src/shell/table.js";
import { h } from "../src/shell/dom.js";

interface Fruit {
  id: number;
  name: string;
}

const FRUIT: Fruit[] = ["fig", "apple", "kiwi", "date", "lime", "pear", "plum"].map((name, i) => ({ id: i + 1, name }));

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

let table: TableControl;
const names = (): string[] => [...table.element.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td")?.textContent ?? "");
const status = (): string => table.element.querySelector("[role=status]")?.textContent ?? "";
const button = (label: string): HTMLButtonElement =>
  [...table.element.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.startsWith(label))!;
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function make(rows?: Fruit[], pageSize = 3): ReturnType<typeof api> {
  const server = api(rows);
  table = createTable<Fruit>({
    caption: "Fruit",
    columns: [
      { key: "name", label: "Name", sortable: true, cell: (f) => f.name },
      { key: "id", label: "Id", cell: (f) => h("code", {}, String(f.id)) },
    ],
    load: server.load,
    pageSize,
    sort: "name",
    filterLabel: "Filter fruit",
    empty: "No fruit.",
    debounceMs: 200,
  });
  document.body.replaceChildren(table.element);
  return server;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createTable", () => {
  it("shows the first page sorted, with a caption, header state and a count", async () => {
    make();
    await table.ready;
    expect(table.element.querySelector("caption")?.textContent).toBe("Fruit");
    expect(names()).toEqual(["apple", "date", "fig"]);
    expect(table.element.querySelector('th[data-key="name"]')?.getAttribute("aria-sort")).toBe("ascending");
    expect(table.element.querySelector('th[data-key="id"] button')).toBeNull(); // not sortable
    expect(status()).toBe("1–3 of 7");
    expect(button("Previous").disabled).toBe(true);
  });

  it("reverses the sort when its header is pressed again, from the first page", async () => {
    const server = make();
    await table.ready;
    button("Next").click();
    await settle();
    button("Name").click();
    await settle();
    expect(server.queries.at(-1)).toMatchObject({ sort: "-name", offset: 0 });
    expect(names()).toEqual(["plum", "pear", "lime"]);
    expect(table.element.querySelector('th[data-key="name"]')?.getAttribute("aria-sort")).toBe("descending");
    expect(table.element.querySelector(".arrow")?.textContent).toBe(" ▼");
  });

  it("pages forward and back and disables the ends", async () => {
    make();
    await table.ready;
    button("Next").click();
    await settle();
    expect(names()).toEqual(["kiwi", "lime", "pear"]);
    button("Next").click();
    await settle();
    expect(names()).toEqual(["plum"]);
    expect(status()).toBe("7–7 of 7");
    expect(button("Next").disabled).toBe(true);
    button("Previous").click();
    await settle();
    expect(names()).toEqual(["kiwi", "lime", "pear"]);
  });

  it("filters after a pause in typing, or at once on Enter, back on the first page", async () => {
    const server = make();
    await table.ready;
    button("Next").click();
    await settle();
    const filter = table.element.querySelector<HTMLInputElement>("input[type=search]")!;
    expect(filter.getAttribute("aria-label")).toBe("Filter fruit");
    filter.value = "p";
    filter.dispatchEvent(new Event("input"));
    filter.value = "pl";
    filter.dispatchEvent(new Event("input"));
    expect(server.queries).toHaveLength(2); // nothing yet
    await vi.advanceTimersByTimeAsync(200);
    expect(server.queries).toHaveLength(3); // one search for both keystrokes
    expect(server.queries.at(-1)).toMatchObject({ q: "pl", offset: 0 });
    expect(names()).toEqual(["apple", "plum"]);

    filter.value = "zzz";
    filter.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await settle();
    expect(names()).toEqual(["Nothing matches “zzz”."]);
    expect(status()).toBe("");
  });

  it("says when there are no rows, and shows a failed load as an alert", async () => {
    make([]);
    await table.ready;
    expect(names()).toEqual(["No fruit."]);

    table = createTable<Fruit>({ caption: "Broken", columns: [{ key: "name", label: "Name", cell: (f) => f.name }], load: () => Promise.reject(new Error("API down")) });
    await table.ready;
    expect(table.element.querySelector("[role=alert]")?.textContent).toBe("API down");
  });

  it("drops a slow answer that a newer request has overtaken", async () => {
    let release: (page: Page<Fruit>) => void = () => undefined;
    const fast = api();
    let calls = 0;
    table = createTable<Fruit>({
      caption: "Race",
      columns: [{ key: "name", label: "Name", sortable: true, cell: (f) => f.name }],
      pageSize: 2,
      load: (query) => (++calls === 2 ? new Promise((resolve) => (release = resolve)) : fast.load(query)),
    });
    await table.ready;
    button("Name").click(); // slow (call 2)
    button("Name").click(); // fast (call 3), sorts descending
    await settle();
    expect(names()).toEqual(["plum", "pear"]);
    release({ items: [{ id: 99, name: "stale" }], total: 1, limit: 2, offset: 0, sort: "name", q: "" });
    await settle();
    expect(names()).toEqual(["plum", "pear"]);
  });
});
