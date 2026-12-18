# Screenshots

Pictures of the web UI for the main [README](../../README.md). They show the React and ui-kit UI, in a browser
1440 × 900 px wide, signed in as an admin. The scripts are made-up samples: the test scripts in
[content/scripts/](../../content/scripts/README.md) and a few short inline ones. No real scripts or data.

| File | What it shows |
| --- | --- |
| [home.png](home.png) | Home: counts, the scripts that failed, and what runs next |
| [home-dark.png](home-dark.png) | Home in the dark theme |
| [scripts.png](scripts.png) | Scripts: every script with its schedule, last result and a Run button |
| [new-script.png](new-script.png) | New script: a dropped `.py` file loaded into the code box, scheduled for weekdays at 9:00 |
| [edit-schedule.png](edit-schedule.png) | Edit script: typed PowerShell code, run every week on Sunday at 3:00 |
| [run-live.png](run-live.png) | A run in progress: its step, a progress bar ("8 of 12") and the output so far |
| [run-output.png](run-output.png) | The Runs tab with a finished run's output open |
| [runs-failed.png](runs-failed.png) | A failed run: exit code 2 and what it printed |
| [code.png](code.png) | The Code tab, with Copy and Download |
| [history.png](history.png) | The History tab: who added or changed the script, and what changed |
| [settings.png](settings.png) | Settings: theme, and the API address for the mobile apps |

## Taking them again

1. Start the app in Docker under its own project name, so it doesn't touch a real install. Here, port 8150 is an
   example: `docker compose -p srshots -f infra/compose.yaml` with the api's port changed to `127.0.0.1:8150:8099`.
2. Make a throwaway admin with `... run --rm api python -m script_runner.core.cli users create-admin demo`. Then add
   a few sample scripts and run them, from the UI or with `POST /api/scripts` and `POST /api/scripts/{id}/run`.
3. Take each page at 1440 × 900 (Playwright: `viewport={"width": 1440, "height": 900}`, `device_scale_factor=1`).
   Save PNGs here under the same names, so the links keep working.
4. Remove the stack and its volume afterwards: `docker compose -p srshots ... down -v`.
