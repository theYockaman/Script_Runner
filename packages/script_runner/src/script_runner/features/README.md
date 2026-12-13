# features

One folder per domain. [`__init__.py`](__init__.py) finds them by convention, so a new feature is a new folder and
nothing else changes.

| File | Provides | Used by |
| --- | --- | --- |
| `models.py` | SQLAlchemy models on `core.db.Base` (each change gets a migration) | services, and Alembic's autogenerate |
| `service.py` | The logic, taking the caller's own `Session` and returning pydantic models | routes (`DATABASE`) and jobs (`with app.session()`) |
| `routes.py` | `router` (FastAPI), under `/api/<feature>`, with `CURRENT_USER` or `ADMIN` | `apps/api` |
| `jobs.py` | `register(app)`, adding `app.jobs` handlers | `apps/worker` |
| `README.md` | What the feature does and its API | people |

Every file is optional. Keep FastAPI out of `service.py` so jobs and tests can reuse it.

## Folder contents

- [audit/](audit/README.md) - Who changed what, and when: services record their own changes (old and new values,
  never secrets); admins read the log at `/api/audit`.
- [backups/](backups/README.md) - Database snapshots in `var/backups`, retention, and restore (`script_runner backup`).
  A job and a service, no tables or routes.
- [scripts/](scripts/README.md) - The app: scripts (a file or command, or inline code in eight languages), run
  on a cron schedule by the worker or on demand, with every run's output. A script that starts failing notifies the
  admins. Also the worked example to copy for a new feature.
- [notifications/](notifications/README.md) - In-app, email and push notifications, delivered by the worker with
  retries; per-user channel preferences.
- [users/](users/README.md) - Users and roles, sign-in sessions, personal API tokens, and `CURRENT_USER` /
  `ADMIN`, which every protected route uses (`script_runner users`).

## Add a feature

1. Copy the parts of `scripts/` you need into a new folder (`tasks/`) and rename inside (`Script` to `Task`).
2. Write its tests in `packages/script_runner/tests/test_<feature>.py`.
3. Add a schedule for its jobs to `content/schedules.toml` if it has any.
4. For its tables: `uv run script_runner db revision -m "add tasks"`, read the migration, then `uv run script_runner db upgrade`.
5. `uv run script_runner validate`, then `uv run pytest`.
