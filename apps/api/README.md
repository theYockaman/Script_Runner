# api

`script-runner-api`: FastAPI on `127.0.0.1:8099`. Wiring only: it starts the app, mounts every feature's router, and serves
the built web UI (`apps/web/dist`) at `/`.

| Path | Who | What |
| --- | --- | --- |
| `/livez` | anyone | The process is up (container health checks). |
| `/health` | signed in | Database check, environment and job kinds. |
| `/api/auth/status`, `/api/auth/login` | anyone | Whether any user exists; sign in. |
| `/api/auth/...` | signed in | Sign out, your account, your API tokens (the `users` feature). |
| `/api/users` | admins | Add, change and deactivate users. |
| `/api/<feature>/...` | as each route declares | Each feature's `routes.py`. |
| `/docs` | anyone | OpenAPI UI. |
| `/` | anyone | The web UI, once built (restart the API after building it). |

"Signed in" means the session cookie from sign-in (the web UI on the same origin), or `Authorization: Bearer` with a
session token (the mobile apps) or a personal API token (`script-runner-cli`, scripts). A request that relies on the cookie
and changes something must send `X-Requested-With: script_runner`. The API won't start on anything but loopback until an
active admin exists (`script_runner users create-admin <you>`).

```sh
uv run script-runner-api                          # or: uv run python scripts/dev/serve.py api  (auto-reload)
SCRIPT_RUNNER_API_PORT=8097 uv run script-runner-api      # a second copy on another port
cd apps/api && uv run pytest
```
