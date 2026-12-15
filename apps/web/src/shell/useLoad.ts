/**
 * `useLoad(fn, deps)`: run an async load, keep its result, error and loading state, and `reload()` it. A result
 * that arrives after the inputs changed is thrown away, so a slow page never overwrites a newer one. A 401 means
 * the session ended, so it signs this page out and the app goes to Sign in.
 *
 * `usePolling(refresh, ms)` keeps a page current while it is on screen.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/api.js";
import { useSession } from "./session.js";

export interface Loaded<T> {
  /** The latest result; it stays while a reload runs, and goes when one fails. */
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload(): void;
  /** Load again in the background: when it fails, what is shown stays. */
  refresh(): void;
}

export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]): Loaded<T> {
  const expired = useExpired();
  const [state, setState] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: true });
  const ticket = useRef(0);
  const run = useCallback(load, deps);

  const start = useCallback((quiet: boolean) => {
    const mine = ++ticket.current;
    if (!quiet) setState((old) => ({ ...old, loading: true }));
    run().then(
      (data) => {
        if (mine === ticket.current) setState({ data, loading: false });
      },
      (error: unknown) => {
        if (mine === ticket.current && !expired(error) && !quiet) setState({ error, loading: false });
      },
    );
  }, [run, expired]);
  const reload = useCallback(() => start(false), [start]);
  const refresh = useCallback(() => start(true), [start]);

  useEffect(() => {
    reload();
    return () => void ticket.current++; // gone, or asking for something else: drop what's on its way
  }, [reload]);

  return { data: state.data, error: state.error, loading: state.loading, reload, refresh };
}

/** Call `refresh` every `ms` while the page is on screen; null stops it. */
export function usePolling(refresh: () => void, ms: number | null): void {
  useEffect(() => {
    if (ms === null) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, ms);
    return () => clearInterval(timer);
  }, [refresh, ms]);
}

/** A check for "the session ended" (a 401 while signed in): signs this page out and returns true. */
export function useExpired(): (error: unknown) => boolean {
  const { user, setUser } = useSession();
  const signedIn = user !== null;
  return useCallback((error: unknown) => {
    if (!signedIn || !(error instanceof ApiError) || error.status !== 401) return false;
    setUser(null);
    return true;
  }, [signedIn, setUser]);
}

/** A message for any thrown value. */
export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
