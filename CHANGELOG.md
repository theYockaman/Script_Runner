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

- **Sign-in:** accounts with roles instead of `SCRIPT_RUNNER_USERS` in `.env`. Make the first admin with
  `script_runner users create-admin`. `SECRET_KEY`, `SESSION_MAX_AGE_HOURS` and `COOKIE_SECURE` are gone.
  Passwords need 8 characters or more.
- **Roles:** staff can only look; adding, editing, deleting and running scripts is admins only.
- **Schedules** run at most once a minute, from the worker: a six-field (seconds) schedule loses its seconds. Numeric
  weekdays follow standard cron (0 = Sunday), not APScheduler 3 (0 = Monday). Missed minutes run once; a script
  still running is skipped.
- **Docker:** one image (API + built UI) and a worker, published on `127.0.0.1:8099` only, instead of a backend on
  `0.0.0.0:8005` and an nginx frontend on `0.0.0.0:3015`. The scripts folder is `SCRIPT_RUNNER_SCRIPTS_DIR`
  (mounted at `/app/content/scripts`), the database is in the `script-runner-var` volume.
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
