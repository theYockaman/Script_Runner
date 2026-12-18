"""Scripts jobs for the worker: start the scheduled scripts that are due."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from script_runner.core.logging import get_logger
from script_runner.features.scripts import runner
from script_runner.features.scripts.service import ScriptsService

if TYPE_CHECKING:
    from script_runner.core.lifecycle import App

log = get_logger("scripts")


def register(app: App) -> None:
    """Add the scripts job handlers."""
    checked = {"until": datetime.now(UTC)}  # schedules missed while the worker was stopped don't run

    @app.jobs.handler("scripts.run_due")
    async def run_due(payload: dict[str, Any]) -> list[int]:
        """Start every enabled script with a scheduled minute since the last check (each once, even if several
        minutes passed). A script still running from its last start is skipped, as before. ``payload`` may give
        ``now`` (ISO text) for tests."""
        now = datetime.fromisoformat(payload["now"]) if "now" in payload else datetime.now(UTC)
        since, checked["until"] = checked["until"], now
        with app.session() as session:
            due = ScriptsService(session, timezone=app.cfg.timezone).due(since, now)
        started = []
        for script_id in due:
            if runner.is_running(script_id):
                log.info("scripts.skip_still_running", script=script_id)
                continue
            if runner.launch(app, script_id, "schedule", wait=bool(payload.get("wait"))) is not None:
                started.append(script_id)
        return started
