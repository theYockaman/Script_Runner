# content

Versioned data, not code: schedules, seed data, templates and anything else the app reads that people edit. Code
lives in `packages/` and `apps/`; `script_runner.core.paths` (`cfg.paths.content`, `.schedules`) is how it finds these
files. Runtime output never goes here; it goes to `var/`. `SCRIPT_RUNNER_ROOT` points the app at another checkout.

The worker reads `schedules.toml` at startup, so restart it after editing. Check your edits first:

```sh
uv run script_runner validate                      # schedules parse, every feature imports
uv run pytest scripts/tests/test_content.py   # every TOML file parses, schedules are well formed
```

## Folder contents

- [schedules.toml](schedules.toml) - Worker schedules: `[[schedules]]` with `name`, `job` (a job kind from a
  feature's `jobs.py`) and `every_minutes`. `run-due-scripts` starts the scripts whose own cron schedule is due (every minute); `daily-backup` runs `backups.snapshot`
  once a day (see [backups](../packages/script_runner/src/script_runner/features/backups/README.md)); `deliver-notifications` sends
  due email and push every minute (see [notifications](../packages/script_runner/src/script_runner/features/notifications/README.md)).
- [scripts/](scripts/README.md) - The scripts folder: files that scripts' commands name, and their working
  directory. Three small examples from the old app.
