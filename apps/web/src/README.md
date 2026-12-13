# src

Web app source. [main.ts](main.ts) loads the styles, makes the API client, maps each route to its view, and starts
the shell. Views never call `fetch` themselves: they use a typed client from `api/`.

## Folder contents

Entry point:

- [main.ts](main.ts) - `VIEWS`, the route-to-view map (typed by `RouteName`, so a route without a view fails the
  build), sends any delete still waiting for its Undo window when the page closes (`pagehide`), then
  `createApp(...).show()`.
- [styles.css](styles.css) - Imports the `@theyockaman/ui` tokens from [../vendor/](../vendor/README.md) (light and
  dark follow the system, or the theme chosen on Settings), maps the app's short names onto them (`--bg`, `--text`, `--accent`, ...), and holds the
  shared classes views use: `stack`, `row`, `muted`, `ok`, `error`, `fields`, `list`. Buttons are secondary by
  default; give the one main action on a screen `class="primary"`, and destructive ones `class="danger"`.

Shell (`shell/`):

- [app.ts](shell/app.ts) - `createApp`: the header with the `NAV` links this user may see and who is signed in (with
  Sign out), the `<main>` the current view renders into, and the hashchange loop. Asks the API who is signed in once,
  sends signed-out visitors to `#/login` (and there after any 401), shows "Admins only" on admin pages to staff,
  keeps the unread count on the Notifications link (on every page change and each minute), keeps the page heading
  and shows "Loading…" while a view renders, shows an error box with Try again if it throws, and drops a slow render
  the user has already navigated away from. The API checks every request itself; this only decides what to show.
- [router.ts](shell/router.ts) - Hash routes: `ROUTES` (patterns like `scripts/:id`), `ACCESS` (who may see each page:
  `public`, `user` or `admin`), `NAV`, `allowed`, `parseRoute`, `href`.
  It also owns the commands: a Commands button in the header, the key listener, and each page's commands
  ("Go to" only the pages this user may see).
- [commands.ts](shell/commands.ts) - The command registry: "Go to" each page, ⌘K / Ctrl+K for the palette, `?` for
  the shortcuts, and each page's own (`ctx.command`). Shortcuts never fire while typing or with a dialog open.
- [palette.ts](shell/palette.ts) - `openPalette`: the command palette, an ARIA combobox in a modal dialog (type to
  filter, arrows to move, Enter to run, Escape to close).
- [help.ts](shell/help.ts) - `openHelp`: the keyboard shortcuts in a modal dialog.
- [theme.ts](shell/theme.ts) - The colour theme: `savedTheme`, `setTheme` and `applyTheme` (system, light or dark,
  saved per browser as `script_runner.theme`, shown as `data-theme` on `<html>`). `public/theme.js` applies it before the
  first paint; `main.ts` follows changes made in other tabs.
- [dialog.ts](shell/dialog.ts) - `confirmDialog({ title, message, confirm, danger })`: a modal native `<dialog>`
  that resolves true or false. Focus stays inside, Escape cancels, a `danger` one starts on Cancel, and focus
  returns afterwards.
- [toast.ts](shell/toast.ts) - `toast(message, { kind, action, onClose })`: short messages in two live regions
  (errors assertive, the rest polite), with an optional action button and Dismiss; paused while hovered or focused.
- [undo.ts](shell/undo.ts) - `later(key, commit, { message, onUndo })`: a destructive change sent after a toast
  with Undo ends (or at once, with keepalive, when the page closes); `isPending(key)` lets views hide the item.
- [table.ts](shell/table.ts) - `createTable`: columns, sortable headers, a filter box and Previous/Next paging, with
  the API doing the sorting, filtering and paging (`load(query)` returns a `Page`). Native buttons and inputs, so it
  all works by keyboard; `aria-sort` on headers; stale answers are dropped. The scripts list is the example.
- [dom.ts](shell/dom.ts) - `h(tag, props, ...children)`, a small element builder. `on*` props become listeners; text
  is never parsed as HTML.

API clients (`api/`):

- [api.ts](api/api.ts) - `ScriptRunnerApi` (`request`, `health`), `ApiError` (which carries FastAPI's `detail`), and `Page`,
  `PageQuery` and `pageParams` for paged lists. The address
  is read on each request: `savedConnection` / `saveConnection` (localStorage `script_runner.apiUrl`), else `DEFAULT_API_URL`
  from `VITE_SCRIPT_RUNNER_API_URL`, else the page's own origin. On the page's own origin requests carry the HttpOnly session
  cookie; on another origin (the mobile apps), the bearer session token from sign-in (`sessionToken`, localStorage
  `script_runner.session`). Every request sends `X-Requested-With: script_runner`.
- [scripts-api.ts](api/scripts-api.ts) - `ScriptsClient` for `/api/scripts` and `/api/languages`: page (sort,
  filter, slice), get, add, update, delete (optionally keepalive), run, runs, history, languages; `languageLabel` and
  `outcome` ("OK", "Exit 3", "Running") for showing them.
- [notifications-api.ts](api/notifications-api.ts) - `NotificationsClient` for `/api/notifications`: list,
  unread count, mark read, channel preferences.
- [audit-api.ts](api/audit-api.ts) - `AuditClient` for `/api/audit` (admins) and the `AuditEntry` type.
- [users-api.ts](api/users-api.ts) - `AuthClient` for `/api/auth` (status, login, logout, me, change password, API
  tokens) and `UsersClient` for `/api/users` (admins: list, create, update, set password).

Views (`views/`), one file per page:

- [view.ts](views/view.ts) - The contract: a `View` is a `title` and a `render(ctx)` returning an element (or a
  promise of one). `ViewContext` gives the API, who is signed in (`user`, `setUser`), the route params, `navigate`
  and `refresh`.
  `command(label, run, keys)` offers a page's action in the palette (and as a shortcut) while it is shown.
- [home.ts](views/home.ts) - `#/`: what `/health` reports.
- [scripts.ts](views/scripts.ts) - `#/scripts`: every script in a `createTable` (language, what it runs,
  schedule, next and last run; sort by name, filter, page), minus any waiting to be deleted; for admins a New script
  form (`n`) and which interpreters the server lacks.
- [script.ts](views/script.ts) - `#/scripts/:id`: one script, its runs with their output, and its history. Admins
  also get Run now (`r`), an Edit form and Delete; Delete asks first, then goes back to the list with an Undo toast.
- [script-form.ts](views/script-form.ts) - `scriptForm`: the add and edit fields (name, language, file or inline
  code, schedule, variables, enabled), shared by both pages.
- [history.ts](views/history.ts) - `historyTable`: audit entries in a `createTable` (when, who and how, action,
  old → new values), used by the script page and the Audit page.
- [audit.ts](views/audit.ts) - `#/audit` (admins): the whole audit log, filtered and paged.
- [notifications.ts](views/notifications.ts) - `#/notifications`: yours, unread in bold, with how each email and
  push delivery went; Open marks one read and goes to its page; Mark all read.
- [users.ts](views/users.ts) - `#/users` (admins): everyone, role and active buttons, add a user, set a password.
- [account.ts](views/account.ts) - `#/account`: where notifications reach you besides the app (email, push), change
  your password, and make, see and revoke your API tokens.
- [settings.ts](views/settings.ts) - `#/settings` (no sign-in needed): the API address for this browser, checked on
  save. Changing it forgets the bearer session.
- [login.ts](views/login.ts) - `#/login`: sign in, with how to make the first admin when nobody can.
- [not-found.ts](views/not-found.ts) - Any hash no route matches.
