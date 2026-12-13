"""Notification jobs for the worker."""

from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING, Any

from script_runner.core.logging import get_logger
from script_runner.features.notifications.service import NotificationsService

if TYPE_CHECKING:
    from script_runner.core.lifecycle import App

log = get_logger("notifications")


def register(app: App) -> None:
    """Add the notification job handlers."""

    def deliver() -> dict[str, int]:
        """Send what's due, on a session of its own (in a worker thread: sending blocks)."""
        with app.session() as session:
            return NotificationsService(session, app.cfg.notifications).deliver_due()

    @app.jobs.handler("notifications.deliver")
    async def deliver_due(_payload: dict[str, Any]) -> dict[str, int]:
        """Send pending email and push deliveries whose time has come (scheduled every minute)."""
        counts = await asyncio.to_thread(deliver)
        if any(counts.values()):
            log.info("notifications.delivered", **counts)
        return counts
