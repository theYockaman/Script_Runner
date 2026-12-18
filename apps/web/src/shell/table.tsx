/**
 * `ServerTable`: a data table whose rows come from the API one page at a time (the API sorts, filters and pages;
 * see `packages/script_runner/src/script_runner/core/paging.py`). The kit's `DataTable` sorts and filters only the
 * rows it was given, so this is the app's own, styled with the kit's tokens, `SearchBar` and `Button`.
 *
 *   <ServerTable<Script>
 *     caption="Scripts"
 *     columns={[{ key: "name", label: "Name", sortable: true, cell: (s) => s.name }]}
 *     load={(query) => scripts.page(query)}
 *     rowKey={(s) => s.id}
 *     sort="name"
 *     reloadKey={version}     // load the same page again when this changes
 *     refreshEvery={(rows) => (rows.some(running) ? 1500 : 20_000)}   // and by itself, quietly
 *   />
 *
 * To show one row's details beside the table instead of under it, pass `selected` and `onSelect` (the button then picks
 * the row), and `onRows` to get the rows shown. `fitRows` sizes each page to the table's height, so it never scrolls:
 * give the table a height from its parent.
 *
 * Every control is a native button or input, so it all works by keyboard. A sortable header is a button (press
 * again to reverse); the filter searches as you type (Enter searches at once). On a narrow screen each row becomes
 * a card. A response that arrives after a newer request is thrown away.
 */

import { Alert, Button, Icon, SearchBar } from "@theyockaman/ui";
import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { Page, PageQuery } from "../api/api.js";
import { message, useExpired } from "./useLoad.js";

export interface Column<T> {
  /** The API's sort name for this column (used only when `sortable`). */
  key: string;
  label: string;
  sortable?: boolean;
  /** A column of buttons: its label is only for screen readers, and it sits at the end of the row. */
  actions?: boolean;
  cell(row: T): ReactNode;
}

export interface ServerTableProps<T> {
  /** Names the table for screen readers; the card around it shows the title. */
  caption: string;
  columns: Column<T>[];
  load(query: PageQuery): Promise<Page<T>>;
  rowKey(row: T): string | number;
  pageSize?: number;
  /** The sort to start with, such as `-created_at`; null leaves it to the API. */
  sort?: string | null;
  filterLabel?: string;
  /** Buttons at the end of the filter bar. */
  tools?: ReactNode;
  /** Shown when there are no rows at all; a search with no matches says so itself. */
  empty?: ReactNode;
  /** Load the current page again whenever this changes. */
  reloadKey?: unknown;
  /** More about a row, shown full width under it when its button (labelled `expandLabel`) is pressed. */
  expand?(row: T): ReactNode;
  expandLabel?: string;
  /** Open this row's details whenever this changes to its key, such as a run that was just started. */
  openKey?: string | number | null;
  /** How long until the page loads itself again, in milliseconds, given the rows shown; null for never. */
  refreshEvery?(rows: T[]): number | null;
  /** Wait after typing before searching, in milliseconds. */
  debounceMs?: number;
  /** The row picked to show beside the table; with `onSelect`, the button picks a row instead of opening it. */
  selected?: string | number | null;
  onSelect?(row: T): void;
  /** Told the rows shown, each time they load. */
  onRows?(rows: T[]): void;
  /** As many rows a page as fit the table's height (which its parent sets), so the table never scrolls. */
  fitRows?: boolean;
}

/** Each row's height when `fitRows` is on, in rem; styles.css gives `.app-table-fit` rows the same. */
const FIT_ROW_REM = 3.25;

export function ServerTable<T>(props: ServerTableProps<T>) {
  const { caption, columns, rowKey, pageSize = 25, filterLabel = "Filter", empty = "Nothing here yet.", reloadKey, expand, expandLabel = "Details", openKey = null, debounceMs = 250, selected = null, onSelect, fitRows = false } = props;
  const [query, setQuery] = useState<PageQuery>({ limit: pageSize, offset: 0, sort: props.sort ?? null, q: "" });
  const [text, setText] = useState("");
  const [page, setPage] = useState<Page<T> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const [settled, setSettled] = useState(0); // counts answers, to time the next refresh from the last one
  const [open, setOpen] = useState<ReadonlySet<string | number>>(new Set());
  const expired = useExpired();
  const ticket = useRef(0);
  const load = useRef(props.load);
  load.current = props.load;
  const refreshEvery = useRef(props.refreshEvery);
  refreshEvery.current = props.refreshEvery;
  const onRows = useRef(props.onRows);
  onRows.current = props.onRows;
  const scroll = useRef<HTMLDivElement>(null);

  const fetchPage = useCallback(() => {
    const mine = ++ticket.current;
    load.current(query).then(
      (next) => {
        if (mine !== ticket.current) return;
        onRows.current?.(next.items);
        setPage(next);
        setError(null);
        setBusy(false);
        setSettled((n) => n + 1);
      },
      (failure: unknown) => {
        if (mine !== ticket.current || expired(failure)) return;
        setError(failure);
        setBusy(false);
        setSettled((n) => n + 1);
      },
    );
  }, [query, expired]);

  useEffect(() => {
    setBusy(true);
    fetchPage();
    return () => void ticket.current++;
  }, [fetchPage, reloadKey]);

  useEffect(() => {
    const wait = busy ? null : refreshEvery.current?.(page?.items ?? []) ?? null;
    if (wait === null) return undefined;
    const timer = setTimeout(() => (document.hidden ? setSettled((n) => n + 1) : fetchPage()), wait);
    return () => clearTimeout(timer);
  }, [busy, page, settled, fetchPage]);

  useEffect(() => {
    if (openKey !== null) setOpen((old) => new Set(old).add(openKey));
  }, [openKey]);

  useEffect(() => {
    const box = scroll.current;
    if (!fitRows || !box || typeof ResizeObserver === "undefined") return undefined;
    const fit = (): void => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const row = Math.max(FIT_ROW_REM * rem, box.querySelector("tbody tr:not(.app-table-empty)")?.getBoundingClientRect().height ?? 0);
      const room = box.clientHeight - (box.querySelector("thead")?.getBoundingClientRect().height ?? 0);
      if (room <= 0) return;
      const limit = Math.max(1, Math.floor(room / row));
      setQuery((old) => (old.limit === limit ? old : { ...old, limit, offset: Math.floor(old.offset / limit) * limit }));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    fit();
    return () => observer.disconnect();
  }, [fitRows, page]); // again with each page, in case its rows came out taller

  const search = useCallback((q: string) => setQuery((old) => (old.q === q ? old : { ...old, q, offset: 0 })), []);
  useEffect(() => {
    const timer = setTimeout(() => search(text.trim()), debounceMs);
    return () => clearTimeout(timer);
  }, [text, search, debounceMs]);

  const sortBy = (key: string): void => setQuery((old) => ({ ...old, offset: 0, sort: old.sort === key ? `-${key}` : key }));
  const turn = (by: number): void => setQuery((old) => ({ ...old, offset: Math.max(0, old.offset + by * old.limit) }));
  const toggle = (id: string | number): void => setOpen((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const items = page?.items ?? [];
  const total = page?.total ?? 0;
  const last = (page?.offset ?? 0) + items.length;
  const width = columns.length + (expand || onSelect ? 1 : 0);

  return (
    <div className={fitRows ? "app-table app-table-fit" : "app-table"} aria-busy={busy || undefined}>
      <div className="app-table-bar">
        <SearchBar size="sm" shape="square" aria-label={filterLabel} placeholder={filterLabel} value={text} onChange={setText} onSearch={(q) => search(q.trim())} />
        {props.tools}
      </div>
      {error ? <div className="app-table-error"><Alert variant="danger">{message(error)}</Alert></div> : null}
      <div className="app-table-scroll" ref={scroll}>
        <table>
          <caption className="app-hidden">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => {
                const state = query.sort === c.key ? "ascending" : query.sort === `-${c.key}` ? "descending" : "none";
                return (
                  <th key={c.key} scope="col" aria-sort={c.sortable ? state : undefined}>
                    {c.sortable ? (
                      <button type="button" onClick={() => sortBy(c.key)}>
                        {c.label}
                        <Icon name={state === "ascending" ? "arrow-up" : state === "descending" ? "arrow-down" : "arrow-up-down"} size={12} />
                      </button>
                    ) : c.actions ? <span className="app-hidden">{c.label}</span> : c.label}
                  </th>
                );
              })}
              {expand || onSelect ? <th scope="col"><span className="app-hidden">{expandLabel}</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {items.map((row) => {
              const id = rowKey(row);
              const picked = onSelect !== undefined && selected === id;
              return (
                <Fragment key={id}>
                  <tr
                    className={onSelect ? (picked ? "app-table-pick app-table-selected" : "app-table-pick") : undefined}
                    onClick={onSelect ? (event) => void ((event.target as HTMLElement).closest("button, a") || onSelect(row)) : undefined}
                  >
                    {columns.map((c) => <td key={c.key} data-label={c.actions ? undefined : c.label} className={c.actions ? "app-table-more" : undefined}>{c.cell(row)}</td>)}
                    {onSelect ? (
                      <td className="app-table-more">
                        <Button size="sm" variant={picked ? "secondary" : "ghost"} aria-pressed={picked} rightIcon="chevron-right" onClick={() => onSelect(row)}>{expandLabel}</Button>
                      </td>
                    ) : expand ? (
                      <td className="app-table-more">
                        <Button size="sm" variant="ghost" aria-expanded={open.has(id)} rightIcon={open.has(id) ? "chevron-up" : "chevron-down"} onClick={() => toggle(id)}>{expandLabel}</Button>
                      </td>
                    ) : null}
                  </tr>
                  {expand && !onSelect && open.has(id) ? <tr className="app-table-detail"><td colSpan={width}>{expand(row)}</td></tr> : null}
                </Fragment>
              );
            })}
            {items.length || error ? null : (
              <tr className="app-table-empty"><td colSpan={width}>{!page ? "Loading…" : page.q ? `Nothing matches “${page.q}”.` : empty}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="app-table-foot">
        <Button size="sm" disabled={query.offset === 0} onClick={() => turn(-1)}>Previous</Button>
        <Button size="sm" disabled={last >= total} onClick={() => turn(1)}>Next</Button>
        <span role="status">{total ? `${(page?.offset ?? 0) + 1}–${last} of ${total}` : ""}</span>
      </div>
    </div>
  );
}
