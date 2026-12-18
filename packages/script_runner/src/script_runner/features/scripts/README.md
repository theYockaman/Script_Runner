# scripts

The app itself. A script is either a command or file path in the scripts folder, or inline code in one of eight
languages. It runs on its cron schedule (the worker) or when an admin starts it (the API, the web UI's Run now, or
`script-runner-cli scripts run`). Every run keeps its exit code and output.

## Who may do what

| | Staff | Admins |
| --- | --- | --- |
| See scripts, their runs and output, their history | yes | yes |
| Add, edit, delete, run | no | yes |

Running a script runs code on the server with the app's permissions, so changes and runs are admins only. (The
app before the rebuild gave every signed-in user full access.)

## How a script runs

- **Inline code** is written to `var/inline/script_<id>_run_<run>.<ext>`, run with its language's interpreter, and
  deleted afterwards. Inline code must name its language.
- **A file** (`report.py --full`) with a known extension, or with a language chosen, runs as `interpreter file args`
  without a shell, in the file's folder. The file must exist; Windows line endings are converted first. It needs
  no execute bit.
- **Anything else** (`echo hi && date`) runs through the shell, in the scripts folder.

| Language | Extensions | Runs with |
| --- | --- | --- |
| Bash | `.sh` `.bash` | `bash` |
| Python | `.py` | `[scripts] python` (default `python3`; Docker sets the image's own), with `-u` |
| Node.js | `.js` `.mjs` `.cjs` | `node` |
| TypeScript | `.ts` `.mts` | `tsx` |
| PowerShell | `.ps1` | `pwsh -NoProfile -NonInteractive -File` |
| Ruby | `.rb` | `ruby` |
| Perl | `.pl` | `perl` |
| PHP | `.php` | `php` |

`GET /api/languages` says which interpreters this server has; the web UI disables the missing ones.

The environment is the app's own, minus every `SCRIPT_RUNNER_*` variable (the database URL, SMTP password and ntfy
token never reach a script), plus the script's `KEY=VALUE` lines. Python scripts get the scripts folder and
`var/python-packages` on `PYTHONPATH`. A Python script that fails with `ModuleNotFoundError` gets the module
pip-installed into `var/python-packages` and one retry, as before; `[scripts] auto_install_python_modules = false`
turns that off.

Exit codes the app sets itself: `127` the interpreter or command isn't installed, `126` permission denied, `2` the
script can't start (no such file, a command that doesn't parse), `-1` the app failed while running it (the error is
in the run's errors).

## Output and progress

What a script prints is saved on its run about once a second while it runs (the last 100,000 characters of each
stream), and whole when it ends. So the web UI and `GET /api/scripts/{id}/runs` show it as it goes. Python runs
unbuffered; Ruby, Perl and others may hold output back until they flush it.

A script can say how far along it is by printing a line on its standard output, and again as it goes. The last one
counts, and the web UI draws it as a progress bar and leaves these lines out of the output:

```
[progress] 3/10 Copying files
[progress] 45%
```

## Schedules

Five-field cron (`minute hour day month weekday`, or `@daily` and friends), read in the app's `timezone` setting
(default America/Chicago). The worker's `scripts.run_due` job runs every minute and starts each enabled script with a
scheduled minute since its last check. Several missed minutes start it once; a script still running from its last
start is skipped; minutes missed while the worker was stopped don't run. Weekdays follow standard cron: 0 or 7 is
Sunday (the old app's scheduler used 0 for Monday; `import-legacy` converts).

A script that starts failing (its first run, or the run before succeeded) notifies every active admin, in the app
and by email or push if they turned those on. One that keeps failing doesn't notify again.

## API

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /api/languages` | signed in | The languages, with `available` |
| `GET /api/scripts` | signed in | A page of scripts (`?limit&offset&sort=name\|created_at&q=`), each with `next_run` and `last_run` |
| `POST /api/scripts` | admin | Add one: `name`, `command` or `code` + `language`, `schedule`, `enabled`, `env` |
| `GET /api/scripts/{id}` | signed in | One script |
| `PATCH /api/scripts/{id}` | admin | Change the fields sent (`PUT` is accepted too, as before) |
| `DELETE /api/scripts/{id}` | admin | Delete it and its runs |
| `POST /api/scripts/{id}/run` | admin | Start a run now: `202 {"status": "queued", "run_id": 7}` |
| `GET /api/scripts/{id}/runs` | signed in | A page of its runs, newest first, with output |
| `GET /api/scripts/{id}/logs?limit=20` | signed in | The latest runs as a plain list (the old endpoint) |
| `GET /api/scripts/{id}/history` | signed in | Who added, changed or deleted it (the audit log) |

## Settings

`[scripts]` in `configs/` (or `SCRIPT_RUNNER_SCRIPTS__*`): `folder` (default `content/scripts`; relative to the
root, or absolute), `python` (default `python3`), `auto_install_python_modules` (default true).

## Moving from the old app

```sh
uv run script_runner import-legacy /path/to/old/data/data.db
```

Copies every script and run into an empty database (it refuses if there are scripts already) and never changes the
old file. Times become UTC. Schedules with a seconds field lose it (with a warning if it wasn't 0); numeric weekdays
become day names that mean what the old scheduler meant; a schedule that still can't be read is dropped and its
script imported disabled. Commands naming the old image's `/app/scripts/` lose that prefix, since paths are relative
to the scripts folder now. Every warning is printed. Point `[scripts] folder` (or Docker's `SCRIPT_RUNNER_SCRIPTS_DIR`)
at the old `scripts/` folder so file paths still resolve.

## Folder contents

- [models.py](models.py) - `scripts` and `script_runs`.
- [languages.py](languages.py) - The language registry, extension detection, `KEY=VALUE` parsing, and
  `check_source` (command or inline code, and the language rules).
- [runner.py](runner.py) - Deciding how to run a script, running it in a thread, recording the run, the Python
  retry, and the failure notification.
- [live.py](live.py) - `run_live`: run a process and hand over its output while it runs.
- [service.py](service.py) - `ScriptsService`: add, edit, delete (audited), pages of scripts and runs, which are due.
- [routes.py](routes.py) - The API above.
- [jobs.py](jobs.py) - `scripts.run_due`, the worker's schedule check.
- [legacy.py](legacy.py) - `import_legacy`, behind `script_runner import-legacy`.
