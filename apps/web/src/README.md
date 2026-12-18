# src

Web app source. [main.tsx](main.tsx) loads the styles and renders `<App>` on the API client. Pages never call `fetch`
themselves: they use a typed client from `api/`.

## Folder contents

Entry point:

- [main.tsx](main.tsx) - Loads the kit's CSS and ours, renders `<App>`, follows a theme change made in another tab, and
  sends any delete still waiting for its Undo window when the page closes (`pagehide`).
- [styles.css](styles.css) - The app's own styles (`app-*`): the page background, the toast corner, unread
  notifications, Home's lists and `ServerTable`. Everything else comes from the kit.

Shell (`shell/`):

- [App.tsx](shell/App.tsx) - `PAGES`, the route-to-page map (typed by `RouteName`, so a route without a page fails the
  build), and the frame: the kit's `AppLayout` with the sidebar, the account menu, the command palette and the shortcut
  list. Asks the API who is signed in, sends signed-out visitors to `#/login` (and there after any 401), shows "Admins
  only" to staff, and keeps the unread count. The API checks every request itself; this only decides what to show.
- [session.tsx](shell/session.tsx) - `useSession()`: the API client, the user, the route, `setUser`, `refreshUnread`.
- [router.ts](shell/router.ts) - Hash routes: `ROUTES` (patterns like `scripts/:id`), `ACCESS` (who may see each page:
  `public`, `user` or `admin`), `NAV` (sidebar and account menu), `allowed`, `parseRoute`, `href`.
- [useLoad.ts](shell/useLoad.ts) - `useLoad(fn, deps)`: data, error, loading, `reload()` and a quiet `refresh()`;
  drops answers that come too late and signs out on a 401. `usePolling(refresh, ms)` keeps a page current. `useExpired` is that check alone; `message(error)` is an error's text.
- [commands.tsx](shell/commands.tsx) - `useCommand(label, run, key)`: a page's action in the palette and as a shortcut
  while it is shown. Shortcuts never fire while typing or with a dialog open. `usePaletteFocus` looks after focus.
- [ui.tsx](shell/ui.tsx) - `Page` (title, badges, actions, back link), `Loading`, `LoadError` with Try again, `CodeArea`,
  `TwoLines` (a line with a smaller one under it), `Ago` ("in 5 minutes") and `when(date)`.
- [schedule.ts](shell/schedule.ts) - Cron in plain words (`inWords`) and as form choices (`choiceOf`, `cronOf`). The same
  file as Workbench's.
- [table.tsx](shell/table.tsx) - `ServerTable`: columns, sortable headers, a filter box, Previous/Next paging and
  expandable rows, with the API doing the sorting, filtering and paging (`load(query)` returns a `Page`). Rows become
  cards on a narrow screen. `refreshEvery` reloads it quietly, and `openKey` opens a row. The scripts list is the example.
  `onSelect` and `selected` pick a row to show beside it instead, and `fitRows` sizes each page to the table's height.
- [confirm.tsx](shell/confirm.tsx) - `useConfirm()`: asks in the kit's `Modal`; a `destructive` question starts on Cancel.
- [toast.tsx](shell/toast.tsx) - `toast(message, { kind, action, onClose })` and `<ToastArea>`: the kit's `Toast`, with
  a close reason, paused while hovered or focused.
- [undo.ts](shell/undo.ts) - `later(key, commit, { message })`: a destructive change sent after a toast with Undo ends
  (or at once, with keepalive, when the page closes); `isPending(key)` lets pages hide the item and
  `usePendingVersion()` tells them when to look again.
- [theme.ts](shell/theme.ts) - The colour theme: `savedTheme`, `setTheme` and `applyTheme` (system, light or dark,
  saved per browser as `script_runner.theme`, shown as `data-theme` on `<html>`). `public/theme.js` applies it before the
  first paint; `main.tsx` follows changes made in other tabs.

API clients (`api/`):

- [api.ts](api/api.ts) - `ScriptRunnerApi` (`request`, `health`), `ApiError` (which carries FastAPI's `detail`), and `Page`,
  `PageQuery` and `pageParams` for paged lists. The address
  is read on each request: `savedConnection` / `saveConnection` (localStorage `script_runner.apiUrl`), else `DEFAULT_API_URL`
  from `VITE_SCRIPT_RUNNER_API_URL`, else the page's own origin. On the page's own origin requests carry the HttpOnly session
  cookie; on another origin (the mobile apps), the bearer session token from sign-in (`sessionToken`, localStorage
  `script_runner.session`). Every request sends `X-Requested-With: script_runner`.
- [scripts-api.ts](api/scripts-api.ts) - `ScriptsClient` for `/api/scripts` and `/api/languages`: page (sort,
  filter, slice), all, get, add, update, delete (optionally keepalive), run, runs, history, languages; `languageLabel` and
  `outcome` ("OK", "Exit 3", "Running") for showing them, and `running` and `failed`.
- [notifications-api.ts](api/notifications-api.ts) - `NotificationsClient` for `/api/notifications`: list,
  unread count, mark read, channel preferences.
- [audit-api.ts](api/audit-api.ts) - `AuditClient` for `/api/audit` (admins) and the `AuditEntry` type.
- [users-api.ts](api/users-api.ts) - `AuthClient` for `/api/auth` (status, login, logout, me, change password, API
  tokens) and `UsersClient` for `/api/users` (admins: list, create, update, set password).

Views (`views/`), one file per page:

- [Home.tsx](views/Home.tsx) - `#/`: how many scripts there are, which failed or are running, what runs next, and what
  `/health` reports.
- [Scripts.tsx](views/Scripts.tsx) - `#/scripts`: every script in a `ServerTable` (what it runs, schedule
  and last run; sort by name, filter, page), minus any waiting to be deleted; for admins a Run button on each and a New
  script dialog (`n`). Also `Source`, `Outcome` and `scheduleWords`, which the other pages share.
- [Script.tsx](views/Script.tsx) - `#/scripts/:id`: one script, with tabs for its runs and their output, its code (with
  Download), its variables, and its history. Admins also get Run now (`r`), an Edit dialog and Delete; Delete asks first, then goes back to the list with an Undo toast.
  On a wide screen the Runs tab fits the screen: the runs on the left, the picked run's output on the right.
- [RunOutput.tsx](views/RunOutput.tsx) - A run in that page's table: its result or progress bar with its step (10/14),
  how long it has taken, and its output, which grows while it runs (`fill`: as tall as its parent, beside the table).
- [run-progress.ts](views/run-progress.ts) - Reads the `[progress] 3/10 Copying files` lines a script prints.
- [ScriptForm.tsx](views/ScriptForm.tsx) - The add and edit fields (name, code from a file or typed, language,
  schedule, enabled, and a new script's variables), shared by both pages. A file picked or dropped on it loads into the code box, with Undo.
  The command field shows only for a script that already runs one.
- [script-file.ts](views/script-file.ts) - Reads that file in the browser: its text, language (extension, then `#!` line)
  and a name. Refuses files that are too big, empty or not text. Also names and downloads a script's code as a file.
- [Variables.tsx](views/Variables.tsx) - `VariablesTab`, where admins change a script's variables (staff see the names),
  and its `VariableFields`, which the New script form uses too.
- [env-text.ts](views/env-text.ts) - Those rows to and from the stored `KEY=VALUE` lines, which names are secret (their
  values are hidden until asked for), and pasting several at once.
- [ScheduleField.tsx](views/ScheduleField.tsx) - The schedule in that form: a choice and a time, or cron.
- [History.tsx](views/History.tsx) - `HistoryTable`: a line for each audit entry (when, who, what in a few words) with the
  values before and after in its Details. Used by the script page and the Audit page.
- [line-diff.ts](views/line-diff.ts) - The lines that differ between two versions of a script's code, for those Details.
- [Audit.tsx](views/Audit.tsx) - `#/audit` (admins): the whole audit log, filtered and paged.
- [Notifications.tsx](views/Notifications.tsx) - `#/notifications`: yours, unread ones marked, with how each email and
  push delivery went; Open marks one read and goes to its page; Mark all read.
- [Users.tsx](views/Users.tsx) - `#/users` (admins): everyone, role and active buttons, add a user, set a password.
- [Account.tsx](views/Account.tsx) - `#/account`: where notifications reach you besides the app (email, push), change
  your password, and make, see and revoke your API tokens.
- [Settings.tsx](views/Settings.tsx) - `#/settings` (no sign-in needed): the theme, and the API address for this
  browser, checked on save. Changing it forgets the bearer session.
- [Login.tsx](views/Login.tsx) - `#/login`: the kit's `LoginPage`, with how to make the first admin when nobody can sign in.
- [NotFound.tsx](views/NotFound.tsx) - Any hash no route matches.
