# script_runner

The app layer: everything that knows what ScriptRunner is. Apps in `apps/` only wire this package up.

## Folder contents

- [src/script_runner/core/](src/script_runner/core/) - Shared plumbing:
  - `config.py` - `AppConfig` and `get_config()`: defaults, then `configs/` TOML layers, then `SCRIPT_RUNNER_*` variables.
    `database_url` (default: SQLite in `var/data`) picks the database; `db_url` is the one in effect.
  - `paths.py` - `find_root()` and `Paths`: `content/` is versioned data, `var/` is runtime output (`data/`,
    `backups/`, `logs/`).
  - `db.py` - SQLAlchemy 2 on SQLite in `var/data/script_runner.db`: `Base` for every feature's models, the engine, and
    the Alembic helpers (`upgrade`, `revision`, `current`). Each request, job or command uses its own session
    (`app.session()`, or `DATABASE` in routes) and never shares it.
  - `lifecycle.py` - `startup()` (which migrates the database) and `shutdown()`, shared by the API and the worker.
  - `jobs.py` - the background job registry the worker runs.
  - `actor.py` - `Actor`: who is making a change (a user and how they came in, or the system from a command or
    job), for the audit log.
  - `paging.py` - `paginate`, `Page` and `PAGE_QUERY` (`?limit=&offset=&sort=&q=`): server-side paging, sorting by
    allowed columns only, and literal, case-insensitive search, for any list the web UI's table shows.
  - `web.py` - `DATABASE`, a session for one request, and `current_app`. Who is calling is decided in
    `features/users/auth.py`.
  - `cli.py` - the `script_runner` command (`validate`, `config`, `paths`, `db upgrade|current|revision`,
    `backup now|list|prune|restore`, `users list|create-admin|create|set-password|deactivate`, `import-legacy FILE`).
- [src/script_runner/features/](src/script_runner/features/README.md) - One folder per domain, found by convention. `scripts` is the
  app, and the worked example to copy for a new feature.
- [src/script_runner/testing.py](src/script_runner/testing.py) - The pytest plugin pytest loads wherever script_runner is installed:
  `--postgres` runs any suite on a throwaway Postgres database per test, and no test ever reaches a real database.
  It also lowers the password-hashing cost so tests that make users stay fast, and replaces the notification
  senders with the `outbox` fake so no test sends email or push.
- [src/script_runner/migrations/](src/script_runner/migrations/README.md) - Alembic migrations for every feature's tables, one
  history, applied at every start.
- [src/script_runner/integrations/](src/script_runner/integrations/README.md) - Wrappers around outside programs and services:
  `email` (SMTP) and `ntfy` (push).
- [tests/](tests/) - pytest suite for core and features.

```sh
cd packages/script_runner && uv run pytest
uv run script_runner validate
```
