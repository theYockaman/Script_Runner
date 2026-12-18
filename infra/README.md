# infra

The Docker image and the Compose stack for the web UI and the API.

| File | What |
| --- | --- |
| [Dockerfile](Dockerfile) | Multi-stage build. `web-build` builds `apps/web/dist`. `api` (the default target) runs `script-runner-api` on :8099 and serves that UI at `/`; it also has what scripts run on (Python, Node, PowerShell, Ruby, PHP, Perl, git, and Claude Code at a fixed version). `web-dev` runs the Vite dev server on :5180. |
| [compose.yaml](compose.yaml) | `api` and `worker` (background jobs: notification delivery, the daily backup) always run. `web` (Vite with hot reload) runs only with `--profile dev`, and `db` (Postgres 17) only with `--profile postgres`. |
| [../.dockerignore](../.dockerignore) | Keeps `.venv`, `node_modules`, `var/`, secrets, tests and the unshipped apps out of the build. |

## Run it

With Docker running, the scripts in the repository root do the usual jobs. Each is safe to run again:

```sh
./install.sh              # build, make the first admin (asks for a name and password), start, wait until it answers
./install.sh --postgres   # the same on Postgres: a random password goes into infra/.env (first install only)
./update.sh               # after getting new files: build, stop, back up ("pre-update"), migrate, start
./compose.sh logs -f api  # any other Compose command, from any folder; adds --profile postgres on Postgres
```

`install.sh` never replaces `infra/.env`, a database or an admin, and backs up an existing database before touching
it. If `update.sh`'s backup or a migration fails, it starts the old version again.

**On Windows**, with Docker Desktop, the PowerShell versions take the same options and do the same steps:
`.\install.ps1` (or `.\install.ps1 --postgres`), `.\update.ps1` and `.\compose.ps1 logs -f api`. They work in the
Windows PowerShell 5.1 that comes with Windows and in PowerShell 7. Windows blocks scripts by default; if it says
running scripts is disabled, run them as `powershell -ExecutionPolicy Bypass -File .\install.ps1`, which allows them
for that one run only. `--postgres` makes `infra\.env` readable by your account alone.

The same steps by hand, from the repository root:

```sh
docker compose -f infra/compose.yaml build
docker compose -f infra/compose.yaml run --rm api python -m script_runner.core.cli users create-admin <you>   # once; see "Security"
docker compose -f infra/compose.yaml up -d                  # http://127.0.0.1:8099 (API + web UI)
docker compose -f infra/compose.yaml --profile dev up -d    # also http://127.0.0.1:5180 (Vite, hot reload)
docker compose -f infra/compose.yaml logs -f api
docker compose -f infra/compose.yaml --profile dev down     # add -v to delete the database volume too
```

Sign in to the web UI as that admin and add everyone else on the **Users** page. For a terminal or a script, make a
personal token on the **Account** page: `curl -H "Authorization: Bearer $SCRIPT_RUNNER_TOKEN" http://127.0.0.1:8099/health`.
Locked out? `docker compose -f infra/compose.yaml run --rm api python -m script_runner.core.cli users set-password <you>`.

`infra/.env`, which Compose reads automatically, is the place for settings such as `SCRIPT_RUNNER_DB_PASSWORD`. It is
gitignored and excluded from the image.

## Settings

The image sets `SCRIPT_RUNNER_ENV=prod`, `SCRIPT_RUNNER_ROOT=/app`, `SCRIPT_RUNNER_USE_LOCAL_CONFIG=false` and `SCRIPT_RUNNER_API_HOST=0.0.0.0`.
Everything else comes from `configs/` and `SCRIPT_RUNNER_*` variables, as outside Docker. Compose passes these through from
your shell or `infra/.env`:

| Variable | Default | What |
| --- | --- | --- |
| `SCRIPT_RUNNER_ENV` | `prod` | Config profile (`configs/<env>/script_runner.toml`). |
| `SCRIPT_RUNNER_API_PORT` / `SCRIPT_RUNNER_WEB_PORT` | `8099` / `5180` | Host ports. |
| `SCRIPT_RUNNER_DATABASE_URL` | empty (SQLite) | The database. See "Postgres" below. |
| `SCRIPT_RUNNER_DB_PASSWORD` | none | The Postgres password, with `--profile postgres`. |

The database (with SQLite) and logs live in the `script-runner-var` volume, mounted at `/app/var`.

## Postgres

SQLite is the default. To run on Postgres instead, add to `infra/.env` (gitignored):

```sh
SCRIPT_RUNNER_DB_PASSWORD=<openssl rand -hex 32>
SCRIPT_RUNNER_DATABASE_URL=postgresql+psycopg://script_runner:<the same password>@db:5432/script_runner
```

Then start with the profile, every time:

```sh
docker compose -f infra/compose.yaml --profile postgres up --build -d
docker compose -f infra/compose.yaml exec db psql -U script_runner             # a SQL shell
docker compose -f infra/compose.yaml --profile postgres down           # add -v to delete both volumes
```

The API migrates the database on start, as with SQLite. Postgres keeps its data in the `script-runner-db` volume and has no
published port: the API reaches it as `db:5432` inside Compose, so it never collides with another Postgres on the
machine. Moving existing data from SQLite to Postgres is not automated; export and import it, or start fresh.

Outside Docker, set `database_url` in `configs/local/script_runner.toml` (or `SCRIPT_RUNNER_DATABASE_URL`) to any Postgres server.

## Backups

Backups go to `var/backups/` in the `script-runner-var` volume (an exact copy on SQLite, a portable `.jsonl.gz` on
Postgres; see [backups](../packages/script_runner/src/script_runner/features/backups/README.md)). The `worker` service takes one
daily. To take one now, or list them, use the API container:

```sh
docker compose -f infra/compose.yaml exec api python -m script_runner.core.cli backup now
docker compose -f infra/compose.yaml exec api python -m script_runner.core.cli backup list
docker compose -f infra/compose.yaml cp api:/app/var/backups ./backups      # copy them off the machine's volume
```

Restore needs the API and the worker stopped, so run it in a one-off container on the same volume (add
`--profile postgres` to each command on Postgres):

```sh
docker compose -f infra/compose.yaml stop worker api
docker compose -f infra/compose.yaml run --rm --no-deps api python -m script_runner.core.cli backup restore <file>
docker compose -f infra/compose.yaml start api worker
```

## Notifications

Email and push go out from the `worker` service (in-app notifications need nothing). Set the channels with these
variables in your shell or `infra/.env`; unset means off. See
[notifications](../packages/script_runner/src/script_runner/features/notifications/README.md).

| Variable | What |
| --- | --- |
| `SCRIPT_RUNNER_NOTIFICATIONS__PUBLIC_URL` | The app's address, for links in email and push. |
| `SCRIPT_RUNNER_NOTIFICATIONS__EMAIL__HOST`, `__PORT` (587), `__USERNAME`, `__PASSWORD`, `__FROM_ADDRESS` | The SMTP server. |
| `SCRIPT_RUNNER_NOTIFICATIONS__PUSH__SERVER`, `__TOKEN` | The ntfy server, and an access token if it needs one. |

## Security

- Inside a container the API must listen on `0.0.0.0`, so it refuses to start until an active admin exists (it
  logs the `users create-admin` command to run). Every route but `/livez`, `/api/auth/status`, sign-in and the web
  UI needs a signed-in user.
- Host ports bind to `127.0.0.1` only. To reach the stack from your own devices, use
  [Tailscale](#run-it-on-a-mac-for-your-tailnet) rather than changing `ports`. To open it to a wider network,
  change the host side of `ports` in `compose.yaml` and put TLS in front of it.
- The API runs as an unprivileged user (`script_runner`, uid 10001). `var/` is its only writable folder.
- `configs/local/script_runner.toml` and `.env` files never enter the image.

## Run it on a Mac for your tailnet

To use the app from your own devices (phone, laptop) without opening it to the internet: run the stack on a Mac
that stays on, and let [Tailscale](https://tailscale.com) give it an HTTPS address that only your tailnet can reach.
The ports stay on `127.0.0.1`; Tailscale forwards to them on the Mac itself.

1. **Install** Docker Desktop and the Tailscale app, and sign in to Tailscale. In the tailnet's admin console, turn
   on MagicDNS and HTTPS certificates (DNS page).
2. **Start the stack** with `./install.sh` from the repository root (see [Run it](#run-it)). It makes the first
   admin and waits until the app answers on `http://127.0.0.1:8099`. Install new versions later with `./update.sh`.

3. **Serve it on the tailnet.** The Mac app's CLI is inside the app bundle:

   ```sh
   alias tailscale=/Applications/Tailscale.app/Contents/MacOS/Tailscale
   tailscale serve --bg http://127.0.0.1:8099      # https://<mac-name>.<tailnet>.ts.net -> the API and web UI
   tailscale serve status                          # shows the address and "(tailnet only)"
   ```

   Open `https://<mac-name>.<tailnet>.ts.net` on another device in the tailnet and sign in as that admin.
   The first request can take a few seconds while Tailscale gets the certificate. Never run `tailscale funnel`:
   that publishes to the internet.
4. **Start on boot.** In Docker Desktop's settings, turn on "Start Docker Desktop when you sign in"; the `api`
   service has `restart: unless-stopped`, so it comes back with Docker. Tailscale starts at login too (its menu
   has "Launch at login"), and `--bg` keeps the serve setting across restarts. Both are apps, so the Mac must be
   signed in: turn on automatic login, and in System Settings > Battery (or Energy) stop the Mac sleeping when
   the display is off.
5. **Stop or remove it:** `tailscale serve --https=443 off`, then `docker compose -f infra/compose.yaml down`.

Who can reach it: every device your tailnet's access rules allow, and devices you share this Mac with. They still
have to sign in: only `/livez`, sign-in and the web UI's files are open.

### Backups

The database lives in the `script-runner-var` volume, inside Docker Desktop's virtual disk, which Time Machine doesn't
back up usefully. Copy it out while the app runs (SQLite's backup API takes a consistent copy):

```sh
docker compose -f infra/compose.yaml exec api python -c \
  "import sqlite3; sqlite3.connect('var/data/script_runner.db').backup(sqlite3.connect('/tmp/script_runner.db'))"
docker compose -f infra/compose.yaml cp api:/tmp/script_runner.db ~/Backups/script-runner-$(date +%F).db
```

Then let Time Machine or another backup tool keep that folder. To restore, copy a backup in and write it over the
database the same way, so the file keeps the app user's ownership:

```sh
docker compose -f infra/compose.yaml cp ~/Backups/script-runner-2026-01-31.db api:/tmp/restore.db
docker compose -f infra/compose.yaml exec api python -c \
  "import sqlite3; sqlite3.connect('/tmp/restore.db').backup(sqlite3.connect('var/data/script_runner.db'))"
```

## When you change the app

- **Add or remove a uv workspace member:** update the `COPY .../pyproject.toml` lines in the Dockerfile to match the
  root `pyproject.toml`. uv needs every member's `pyproject.toml` to read the lock file.
- **Drop the web UI:** delete the `web-*` stages, the `COPY --from=web-build` line and the `web` service.
- **Add a setting the worker or API reads from the environment:** add it to `x-app-environment` in `compose.yaml`,
  so both services get it.
