# Script Runner

Add scripts (a file or command, or inline code in Bash, Python, Node.js, TypeScript, PowerShell, Ruby, Perl or PHP),
run them on a cron schedule or on demand, and keep every run's exit code and output. A web UI for people, an API and a
terminal client for everything else. Runs in Docker on one machine, or straight from a checkout.

Built on [AppTemplate](https://github.com/theYockaman/AppTemplate) 0.2.0: a uv monorepo where a FastAPI API, a
background worker and a terminal client share one app package, and a plain TypeScript web UI is served by the API.
Layers only import to the right: `apps -> script_runner -> utilities-kit`. The app is one feature,
[scripts](packages/script_runner/src/script_runner/features/scripts/README.md); accounts, the audit log, notifications
and backups come from the template.

## Screenshots

| Home | Scripts |
| --- | --- |
| [![Home: script counts, failed runs and what runs next](docs/screenshots/home.png)](docs/screenshots/home.png) | [![Scripts: each script's schedule, last result and a Run button](docs/screenshots/scripts.png)](docs/screenshots/scripts.png) |
| **A run in progress** | **New script from an uploaded file** |
| [![A run with its progress bar and live output](docs/screenshots/run-live.png)](docs/screenshots/run-live.png) | [![The New script dialog with an uploaded Python file and a weekday schedule](docs/screenshots/new-script.png)](docs/screenshots/new-script.png) |
| **Schedules** | **Run output** |
| [![The Edit script dialog with a weekly schedule](docs/screenshots/edit-schedule.png)](docs/screenshots/edit-schedule.png) | [![The Runs tab with a finished run's output](docs/screenshots/run-output.png)](docs/screenshots/run-output.png) |

[docs/screenshots/](docs/screenshots/README.md) has the rest (a failed run, the Code and History tabs, Settings, dark
theme) and how to take them again. They use made-up sample scripts only.

## Folder contents

- [.claude/](.claude/bots/README.md) - Project bots shared by Claude and Codex, plus Claude Code's card-worker agent and `/work-card` skill. [AGENTS.md](AGENTS.md) has the rules for both.
- [.github/dependabot.yml](.github/dependabot.yml) - Weekly dependency update PRs for the uv workspace and every
  Node app (minor and patch grouped). Check each one locally before merging (see Versions).
- [.kanbn/](.kanbn/README.md) - The board: one card per piece of work, and the plan in [plan.md](.kanbn/plan.md).
- [packages/](packages/README.md) - The layers: utilities-kit and script_runner.
- [apps/](apps/README.md) - Thin entry points: `api` (FastAPI on :8099), `worker` (scheduled scripts and other background jobs), `cli` (terminal client), `web` (browser UI).
- [configs/](configs/README.md) - TOML settings profiles (`base`, `dev`, `prod`, and a private `local`).
- [content/](content/README.md) - Data, not code: the worker's schedules, and `scripts/`, the default scripts folder.
- [docs/screenshots/](docs/screenshots/README.md) - Pictures of the web UI, and how to take them again.
- [infra/](infra/README.md) - The Docker image and the Compose stack, and how to run it on a Mac for your tailnet.
- [install.sh](install.sh), [update.sh](update.sh), [compose.sh](compose.sh) - Install the app in Docker, install a
  new version (backup and migrations first), and run any other Docker Compose command from any folder.
  [install.ps1](install.ps1), [update.ps1](update.ps1) and [compose.ps1](compose.ps1) do the same on Windows.
- [.gitattributes](.gitattributes) - Keeps the `.sh` scripts' LF line endings on Windows checkouts.
- [scripts/](scripts/README.md) - The bot runner, repository checks, local setup and CI helpers (the repository's
  own tooling; the scripts the app runs live in `content/scripts/`).
- [var/](var/README.md) - Gitignored runtime output: database, logs, bot runs, end-to-end test roots.

## Getting started

From the repository root, with Python 3.11+, uv and Node.js 20+:

```sh
uv run --no-sync python scripts/dev/bootstrap.py --web   # uv sync, npm ci, local config
npm --prefix apps/web run build
uv run script-runner-api
```

Make the first admin with `uv run script_runner users create-admin <you>`, then open [Script Runner](http://127.0.0.1:8099/) and
sign in. Admins add everyone else on the **Users** page; staff can see scripts and their runs, admins change and run
them. Schedules run in the worker: start it with `uv run python apps/worker/main.py` in a second terminal.
[scripts/dev](scripts/dev/README.md) has the launchers with auto-reload. Scripts that name a file find it in
`content/scripts/` unless `[scripts] folder` says otherwise.

Coming from the old Script Runner (`docker-compose.yml` with a backend on :8005 and a frontend on :3015)? Copy its
`data/data.db` somewhere, then `uv run script_runner import-legacy <that file>` (or the same through
`./compose.sh run --rm api python -m script_runner.core.cli import-legacy /app/var/data.db` after copying it into the
volume), and set `SCRIPT_RUNNER_SCRIPTS_DIR` to the old `scripts/` folder. Accounts no longer come from `.env`: make
them with `create-admin` and the Users page.

Or run the API, web UI and worker in Docker. [infra/](infra/README.md) has the details:

```sh
SCRIPT_RUNNER_SCRIPTS_DIR=~/scripts ./install.sh   # scripts folder on the host (default: content/scripts)
./install.sh                     # build, make the first admin, start: http://127.0.0.1:8099 (--postgres for Postgres)
./update.sh                      # later, after getting new files: build, back up, migrate, restart
./compose.sh ps                  # any other Compose command
./compose.sh --profile dev up    # adds Vite hot reload on :5180
```

On Windows, use the PowerShell versions in the same way: `.\install.ps1`, `.\update.ps1`, `.\compose.ps1 ps`. If
Windows says running scripts is disabled, run them as `powershell -ExecutionPolicy Bypass -File .\install.ps1`.

Run tests per package (`cd packages/script_runner && uv run pytest`) or all at once from the root:
`uv run pytest packages apps scripts/tests`. Browser tests use Playwright: set up once with
`uv run --no-sync python scripts/dev/bootstrap.py --e2e`, then run `npm --prefix apps/web run e2e` or
`uv run python scripts/ci/check.py --e2e` ([apps/web](apps/web/README.md#end-to-end-tests) has the details).
Everything CI checks: `uv run python scripts/ci/check.py`.

## Versions

- [TEMPLATE_VERSION](TEMPLATE_VERSION) is the template's version, and [CHANGELOG.md](CHANGELOG.md) says what changed
  in each one. A release is a `v<version>` tag on `main` with a GitHub release whose notes come from the changelog.
- In an app made from the template, `TEMPLATE_VERSION` records the template version it started from. To catch up
  with a newer template, run `python3 scripts/template_diff.py -o template.patch` in the app. It fetches the
  template at that version and at the latest release, renames both to the app's name, and writes the difference as
  a patch, leaving out what the app owns (`CHANGELOG.md`, `.kanbn/`, `TEMPLATE_VERSION`, the README's Status) and
  anything the app removed. Apply it with `git apply --3way template.patch`, run the checks, then set
  `TEMPLATE_VERSION` to the new version. The template's changelog says what each version changed.
- The `0.1.0` in each `pyproject.toml` and `package.json` is the app's own version and starts at 0.1.0 in every
  new app.
- **Dependency updates:** Dependabot opens weekly PRs (Python minor and patch bumps in one, Node in another, majors
  alone, at most 3 open each). There is no CI workflow, so check each locally before merging:
  `gh pr checkout <number> && uv sync && uv run python scripts/ci/check.py --e2e`.
- [MIT license](LICENSE). Apps copied from the template carry it too; replace it if an app needs other terms.

## Status

Rebuilt on AppTemplate 0.2.0 from the FastAPI + APScheduler app (`app/main.py`, `frontend/index.html`). Everything
the old app did works, plus accounts with roles, an audit log, failure notifications, backups, paged lists and a
terminal client. See [CHANGELOG.md](CHANGELOG.md) for what changed and what to check when moving over. The roadmap is
[.kanbn/plan.md](.kanbn/plan.md).
