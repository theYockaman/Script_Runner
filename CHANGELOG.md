# Changelog

Changes to ScriptRunner, newest first.

## Unreleased

Rebuilt on AppTemplate 0.2.0 (see `TEMPLATE_VERSION`). The old app (`app/main.py`, `frontend/index.html`,
`docker-compose.yml`) is replaced; its tests are ported to `packages/script_runner/tests/` and `apps/`.

Kept:

- Scripts as a command or file path, or inline code; the same eight languages, extension detection, shell fallback,
  CRLF fixing, `KEY=VALUE` variables, the Python auto-install and retry, and the exit codes 127, 126, 2 and -1.
- The same API paths: `/api/languages`, `/api/scripts`, `/api/scripts/{id}`, `/run`, `/logs`. `PUT` still edits.
- Cron schedules in America/Chicago (now the `timezone` setting).

Changed (check these when moving over):

- **Web UI:** rebuilt with React and `@theyockaman/ui` 0.7.0: a sidebar, an account menu (Account, Settings, Sign
  out), a new sign-in page, and tables that become cards on a phone. Revoking an API token now asks first.
  - Home shows how many scripts there are, which failed or are running, and what runs next.
  - Scripts can be run from the list. Lists and runs update by themselves, and a run you start opens its own output.
  - New script and Edit are dialogs, with the schedule picked as "Weekdays" and a time (or typed as cron) and shown
    in words. A script's runs, code and history are tabs, and its code can be downloaded as a file.
  - A script's variables have their own tab: a name and a value each, with secret-looking values hidden until asked for.
    Pasting `KEY=VALUE` lines adds several. (Edit no longer has them; New script does.)
  - Fixed: an edit that changed only a variable's value was dropped, though the page said it was saved. The history now
    names the variables that changed, never their values.
  - A run shows a progress bar and its output while it goes (saved every second; the last 100,000 characters until it
    ends, then all of it). A script sets the bar by printing lines like `[progress] 3/10 Copying files` or
    `[progress] 45%`; without them the bar only shows that it is busy.
  - On a wide screen (1200 px and up) a script's Runs tab fits the screen with nothing to scroll: as many runs as fit on
    the left, each running one with its step (such as 10/14), and the picked run's progress and output on the right.
  - History and the audit log are a line for each change ("Code +18 −3 · Turned on"). Details has the values before and
    after, and only the lines of code that changed.
  - A new script's source is a file or typed code. An uploaded or dropped file (up to 500 KB) loads into a code box to
    check, with its language and name filled in. The form no longer adds scripts that run a command on the server; the
    API still does, and those already there can still be edited.
- **Sign-in:** accounts with roles instead of `SCRIPT_RUNNER_USERS` in `.env`. Make the first admin with
  `script_runner users create-admin`. `SECRET_KEY`, `SESSION_MAX_AGE_HOURS` and `COOKIE_SECURE` are gone.
  Passwords need 8 characters or more.
- **Roles:** staff can only look; adding, editing, deleting and running scripts is admins only.
- **Schedules** run at most once a minute, from the worker: a six-field (seconds) schedule loses its seconds. Numeric
  weekdays follow standard cron (0 = Sunday), not APScheduler 3 (0 = Monday). Missed minutes run once; a script
  still running is skipped.
- **Docker:** one image (API + built UI) and a worker, published on `127.0.0.1:8099` only, instead of a backend on
  `0.0.0.0:8005` and an nginx frontend on `0.0.0.0:3015`. The scripts folder is `SCRIPT_RUNNER_SCRIPTS_DIR`
  (mounted at `/app/content/scripts`), the database is in the `script-runner-var` volume. The image also has git and
  Claude Code, for scripts that work on repositories.
- **Files:** inline code is written to `var/inline/`, not the scripts folder; auto-installed Python modules go to
  `var/python-packages`, not the interpreter's site-packages. Python scripts run with `[scripts] python` (the
  image's own `python3` in Docker).
- **Times** are stored in UTC (the old app stored America/Chicago wall-clock times).
- **Environment:** `SCRIPT_RUNNER_*` variables (database URL, mail and push secrets) are removed from scripts'
  environment.

Added:

- `script_runner import-legacy <data.db>`: copies scripts and runs from the old database, converting times,
  schedules and `/app/scripts/` paths, with a warning for each change.
- Run history paged on the server, the next run time, and each script's change history (the audit log).
- An in-app, email or push notification to admins when a script starts failing.
- `script-runner-cli scripts list | run | logs`.
- Postgres as an option, backups with retention, `script_runner validate`.

Removed: `backup-daily.sh` (it archived `/app/data`, which no longer exists; the daily database backup replaces
it), `test_cron.sh` (it wrote to a path on one Windows machine), and the template's example `notes` feature (its
empty table is dropped by migration 0005).
