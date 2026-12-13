/**
 * The contract every view in this folder follows. A view is a title plus a `render`
 * that builds the page's element from the context; the shell (`shell/app.ts`) shows a
 * loading line while it runs and an error box if it throws.
 */

import type { ScriptRunnerApi } from "../api/api.js";
import type { User } from "../api/users-api.js";
import type { RouteName } from "../shell/router.js";

export interface ViewContext {
  api: ScriptRunnerApi;
  /** Who is signed in (null on public pages when nobody is). */
  user: User | null;
  /** Tell the shell who is now signed in (after sign-in), or nobody (after sign-out). */
  setUser(user: User | null): void;
  /** The route's params, such as `{ id: "3" }` for `#/scripts/3`. */
  params: Record<string, string>;
  /** Go to another route (`ctx.navigate("script", { id: "3" })`). */
  navigate(name: RouteName, params?: Record<string, string>): void;
  /** Render the current route again (after a change the page should show). */
  refresh(): void;
  /**
   * Offer a command in the palette (⌘K / Ctrl+K) while this page is shown, such as "New script";
   * `keys` ("n") also makes it a shortcut. Cleared when the page changes.
   */
  command(label: string, run: () => void, keys?: string): void;
}

export interface View {
  title: string;
  render(ctx: ViewContext): HTMLElement | Promise<HTMLElement>;
}
