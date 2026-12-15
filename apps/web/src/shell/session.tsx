/** The session: the API client, who is signed in, and the route. Pages read it with `useSession()`. */

import { createContext, useContext } from "react";
import type { ScriptRunnerApi } from "../api/api.js";
import type { User } from "../api/users-api.js";
import type { Route } from "./router.js";

export interface Session {
  api: ScriptRunnerApi;
  /** Who is signed in (null on public pages when nobody is). */
  user: User | null;
  /** Tell the app who is now signed in (after sign-in), or nobody (after sign-out, or any 401). */
  setUser(user: User | null): void;
  route: Route;
  /** Ask the frame to reload the unread count (after reading notifications). */
  refreshUnread(): void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession outside <App>");
  return session;
}
