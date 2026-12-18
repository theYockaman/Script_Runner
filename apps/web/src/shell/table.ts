/**
 * `createTable`: a data table whose rows come from the API one page at a time (the API
 * sorts, filters and pages; see `packages/script_runner/src/script_runner/core/paging.py`).
 *
 *   const table = createTable<Script>({
 *     caption: "Scripts",
 *     columns: [
 *       { key: "name", label: "Name", sortable: true, cell: (s) => h("a", { href: href("script", { id: String(s.id) }) }, s.name) },
 *       { key: "created_at", label: "Added", sortable: true, cell: (n) => new Date(n.created_at).toLocaleString() },
 *     ],
 *     load: (query) => scripts.page(query),
 *     sort: "-created_at",
 *   });
 *   await table.ready;            // the first page is on screen
 *   section.append(table.element);
 *
 * Keyboard: every control is a native button or input, so Tab reaches them and Enter or
 * Space works them. A sortable header is a button (click again to reverse); the filter box
 * searches as you type (Enter searches at once); Previous and Next page. Focus stays where
 * it was while rows reload. A response that arrives after a newer request is thrown away.
 */

import type { Page, PageQuery } from "../api/api.js";
import { h } from "./dom.js";

export interface Column<T> {
  /** The API's sort name for this column (used only when `sortable`). */
  key: string;
  label: string;
  sortable?: boolean;
  cell(row: T): Node | string;
}

export interface TableOptions<T> {
  /** Names the table for screen readers (shown as its caption). */
  caption: string;
  columns: Column<T>[];
  load(query: PageQuery): Promise<Page<T>>;
  pageSize?: number;
  /** The sort to start with, such as `-created_at`; null leaves it to the API. */
  sort?: string | null;
  filterLabel?: string;
  /** Shown when there are no rows at all; a search with no matches says so itself. */
  empty?: string;
  /** Wait after typing before searching, in milliseconds. */
  debounceMs?: number;
}

export interface TableControl {
  element: HTMLElement;
  /** Resolves once the first page is on screen. */
  ready: Promise<void>;
  /** Load the current page again (after a change elsewhere). */
  reload(): Promise<void>;
}

export function createTable<T>(options: TableOptions<T>): TableControl {
  const query: PageQuery = { limit: options.pageSize ?? 25, offset: 0, sort: options.sort ?? null, q: "" };
  let total = 0;
  let ticket = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const filter = h("input", { type: "search", name: "q", "aria-label": options.filterLabel ?? "Filter", placeholder: options.filterLabel ?? "Filter" });
  const headers = options.columns.map((column) => {
    const th = h("th", { scope: "col", "data-key": column.key });
    if (column.sortable) {
      const button = h("button", { type: "button", class: "sort", onclick: () => void sortBy(column.key) }, column.label, h("span", { class: "arrow", "aria-hidden": "true" }));
      th.append(button);
    } else {
      th.append(column.label);
    }
    return th;
  });
  const body = h("tbody");
  const status = h("p", { class: "muted", role: "status", "aria-live": "polite" });
  const previous = h("button", { type: "button", class: "quiet", onclick: () => void turn(-1) }, "Previous");
  const next = h("button", { type: "button", class: "quiet", onclick: () => void turn(1) }, "Next");
  const table = h("table", { class: "data" }, h("caption", {}, options.caption), h("thead", {}, h("tr", {}, ...headers)), body);
  const element = h(
    "div",
    { class: "data-table stack" },
    filter,
    h("div", { class: "scroll" }, table),
    h("div", { class: "row pager" }, previous, next, status),
  );

  filter.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => void search(), options.debounceMs ?? 250);
  });
  filter.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    clearTimeout(timer);
    void search();
  });

  function search(): Promise<void> {
    query.q = filter.value.trim();
    query.offset = 0;
    return load();
  }

  function sortBy(key: string): Promise<void> {
    query.sort = query.sort === key ? `-${key}` : key;
    query.offset = 0;
    return load();
  }

  function turn(direction: number): Promise<void> {
    query.offset = Math.max(0, query.offset + direction * query.limit);
    return load();
  }

  function paint(page: Page<T>): void {
    total = page.total;
    query.sort = page.sort;
    for (const th of headers) {
      const key = th.dataset.key ?? "";
      const state = page.sort === key ? "ascending" : page.sort === `-${key}` ? "descending" : "none";
      th.setAttribute("aria-sort", state);
      const arrow = th.querySelector(".arrow");
      if (arrow) arrow.textContent = state === "ascending" ? " ▲" : state === "descending" ? " ▼" : "";
    }
    const colspan = String(options.columns.length);
    if (page.items.length) {
      body.replaceChildren(...page.items.map((row) => h("tr", {}, ...options.columns.map((c) => h("td", {}, c.cell(row))))));
    } else {
      const message = page.q ? `Nothing matches “${page.q}”.` : (options.empty ?? "Nothing here yet.");
      body.replaceChildren(h("tr", {}, h("td", { colspan, class: "muted" }, message)));
    }
    const first = total ? page.offset + 1 : 0;
    const last = page.offset + page.items.length;
    status.textContent = total ? `${first}–${last} of ${total}` : "";
    previous.disabled = page.offset === 0;
    next.disabled = last >= total;
  }

  async function load(): Promise<void> {
    const mine = ++ticket;
    element.setAttribute("aria-busy", "true");
    try {
      const page = await options.load({ ...query });
      if (mine !== ticket) return;
      paint(page);
    } catch (error) {
      if (mine !== ticket) return;
      body.replaceChildren(
        h("tr", {}, h("td", { colspan: String(options.columns.length), class: "error", role: "alert" }, error instanceof Error ? error.message : String(error))),
      );
    } finally {
      if (mine === ticket) element.removeAttribute("aria-busy");
    }
  }

  return { element, ready: load(), reload: load };
}
