# cli

`script-runner-cli`: a terminal client that talks to `script-runner-api` over HTTP. It imports nothing from the app layer, so it can
run on another machine.

Every command but `--help` needs a personal API token: sign in to the web UI, open **Account**, and create one
under **API tokens**. It is shown once. Put it in `SCRIPT_RUNNER_TOKEN` (`read -s SCRIPT_RUNNER_TOKEN; export SCRIPT_RUNNER_TOKEN` keeps it
out of your shell history); `SCRIPT_RUNNER_URL` picks the server (default `http://127.0.0.1:8099`).

```sh
uv run script-runner-cli health
uv run script-runner-cli scripts list --search backup --sort name --limit 50
uv run script-runner-cli scripts run 3          # admins only; prints the run id
uv run script-runner-cli scripts logs 3 --limit 2
SCRIPT_RUNNER_URL=http://127.0.0.1:8097 uv run script-runner-cli health
```

A revoked token, or one whose user was deactivated, gets `401`.
