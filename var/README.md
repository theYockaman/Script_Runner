# var

Runtime output, gitignored except this file. Nothing here is source; delete any of it and the app recreates what it
needs on the next start.

- `data/` - The SQLite database (`script_runner.db`).
- `backups/` - Database backups from `script_runner backup` and the worker's daily job.
- `logs/` - JSON Lines logs (`script_runner.jsonl`).
- `bots/` - Results of `scripts/bots.py run`.
- `e2e/` - The throwaway root the Playwright tests start the API in (`apps/web`).
