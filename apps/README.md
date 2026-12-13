# apps

Thin entry points. They wire the `script_runner` package up, or wrap the web UI, and contain no business logic: features all
live in [`packages/script_runner`](../packages/script_runner/README.md).

| App | Language | Talks to the app by | Run |
| --- | --- | --- | --- |
| [api](api/README.md) | Python (uv workspace) | importing `script_runner` | `uv run script-runner-api` |
| [worker](worker/README.md) | Python script | importing `script_runner` | `uv run python apps/worker/main.py` |
| [cli](cli/README.md) | Python (uv workspace) | HTTP to the API | `uv run script-runner-cli health` |
| [web](web/README.md) | TypeScript, Vite | HTTP to the API | `npm --prefix apps/web run dev` |

`api` and `cli` are members of the uv workspace. `worker` is not a package: its script runs from the repository
root. The Node apps are separate npm packages, each with its own `package.json` and `npm run check`.

## Folder contents

- [api/](api/README.md) - FastAPI on :8099 (`script-runner-api`). Mounts every feature's routes, `/livez`, `/health`, and the
  built web UI.
- [worker/](worker/README.md) - `main.py` runs the schedules in `content/schedules.toml` against the features' jobs.
- [cli/](cli/README.md) - `script-runner-cli`, a terminal client of the API over HTTP.
- [web/](web/README.md) - The browser UI in plain TypeScript, one file per page in `src/views/` (Vite dev server on
  :5180, served by the API once built).
