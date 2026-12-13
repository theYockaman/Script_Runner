"""Import an old Script Runner database (``data/data.db``, the FastAPI + APScheduler app before the rebuild).

The old file is opened read-only and never changed. Scripts get new ids (their runs follow them); times, stored as
America/Chicago wall-clock times without a zone, become UTC. Schedules are converted to what the new scheduler reads:

- six fields (seconds first) lose the seconds: schedules run at most once a minute now;
- numeric weekdays meant Monday = 0 in the old scheduler (APScheduler 3) and Sunday = 0 in standard cron, so they
  are rewritten as day names (``1-5`` was Tuesday to Saturday, and becomes ``tue,wed,thu,fri,sat``);
- a schedule that still doesn't parse is dropped and its script imported disabled, with a warning.

Commands that named the old container's scripts folder (``/app/scripts/backup.sh``) get the folder removed
(``backup.sh``): paths are relative to the new scripts folder, wherever it is mounted.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session
from utilities_kit.cron import CronError, CronExpression

from script_runner.core.actor import Actor
from script_runner.features.audit.service import diff, record
from script_runner.features.scripts.languages import LANGUAGES, check_source
from script_runner.features.scripts.models import RunRow, ScriptRow
from script_runner.features.scripts.service import audit_view

OLD_ZONE = ZoneInfo("America/Chicago")
OLD_DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")  # APScheduler 3: 0 is Monday
OLD_SCRIPTS_DIR = "/app/scripts/"  # SCRIPTS_DIR in the old Docker image


@dataclass
class Imported:
    """What an import did: how many scripts and runs it copied, and what the operator should look at."""

    scripts: int = 0
    runs: int = 0
    warnings: list[str] = field(default_factory=list)


def to_utc(value: str | None) -> str | None:
    """An old naive Chicago time (``2025-03-01 02:00:00.123456``) as UTC text; None stays None."""
    if not value:
        return None
    moment = datetime.fromisoformat(str(value)).replace(tzinfo=OLD_ZONE)
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _days(part: str) -> list[int]:
    """One item of an old weekday field (``3``, ``1-5``, ``0-6/2``, ``*/2``) as old day numbers."""
    step = 1
    if "/" in part:
        part, step_text = part.split("/", 1)
        step = int(step_text)
    if part == "*":
        first, last = 0, 6
    elif "-" in part:
        first_text, last_text = part.split("-", 1)
        first, last = int(first_text), int(last_text)
    else:
        first = last = int(part)
    if not (0 <= first <= 6 and 0 <= last <= 6 and first <= last and step >= 1):
        raise ValueError(part)
    return list(range(first, last + 1, step))


def convert_weekdays(field_text: str) -> str:
    """An old weekday field with numbers in it, as day names. Names and ``*`` pass through unchanged."""
    if not any(ch.isdigit() for ch in field_text):
        return field_text
    names: list[str] = []
    for part in field_text.lower().split(","):
        if part.isalpha() or (part.replace("-", "").isalpha()):
            names.append(part)
            continue
        names += [OLD_DAYS[day] for day in _days(part) if OLD_DAYS[day] not in names]
    return ",".join(names)


def convert_schedule(old: str | None) -> tuple[str | None, list[str]]:
    """An old schedule as a five-field one for the new scheduler, with notes on what changed."""
    if not old or not old.strip():
        return None, []
    notes: list[str] = []
    fields = old.split()
    if len(fields) == 6:
        seconds, fields = fields[0], fields[1:]
        if seconds != "0":
            notes.append(f"seconds field {seconds!r} dropped: it now runs at most once a minute")
    if len(fields) != 5:
        raise ValueError(f"{old!r} has {len(fields)} fields")
    weekday = convert_weekdays(fields[4])
    if weekday != fields[4]:
        notes.append(f"weekday {fields[4]!r} (Monday = 0 in the old app) is now {weekday!r}")
    fields[4] = weekday
    new = " ".join(fields)
    CronExpression.parse(new)
    return new, notes


def import_legacy(session: Session, path: Path) -> Imported:
    """Copy every script and run from the old database at ``path`` into this one, as the system via the CLI.

    Refuses (ValueError) when this database already has scripts, so running it twice can't make duplicates.
    """
    if session.scalar(select(func.count()).select_from(ScriptRow)):
        raise ValueError("this database already has scripts; import into a new one")
    old = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    old.row_factory = sqlite3.Row
    actor = Actor.system("import-legacy")
    result = Imported()
    try:
        columns = {row["name"] for row in old.execute("PRAGMA table_info(scripts)")}
        if not {"id", "name", "command", "schedule", "enabled"} <= columns:
            raise ValueError(f"{path} isn't an old Script Runner database (no scripts table)")
        new_ids: dict[int, int] = {}
        for row in old.execute("SELECT * FROM scripts ORDER BY id"):
            old_id, name = row["id"], (row["name"] or "").strip() or f"Script {row['id']}"
            language = row["language"] if "language" in columns else None
            if language not in LANGUAGES:
                language = None
            code = row["code"] if "code" in columns else None
            old_command = row["command"] or ""
            if OLD_SCRIPTS_DIR in old_command:
                result.warnings.append(f"script {old_id} ({name}): {OLD_SCRIPTS_DIR} removed from its command; "
                                       f"paths are relative to the scripts folder now")
            try:
                command, code, language = check_source(old_command.replace(OLD_SCRIPTS_DIR, ""), code, language)
            except ValueError as exc:
                result.warnings.append(f"script {old_id} ({name}): skipped, {exc}")
                continue
            enabled = bool(row["enabled"])
            try:
                schedule, notes = convert_schedule(row["schedule"])
                result.warnings += [f"script {old_id} ({name}): {note}" for note in notes]
            except (ValueError, CronError) as exc:
                schedule, enabled = None, False
                result.warnings.append(f"script {old_id} ({name}): schedule {row['schedule']!r} can't be read "
                                       f"({exc}); imported disabled with no schedule")
            created = to_utc(row["created_at"]) if "created_at" in columns else None
            updated = to_utc(row["updated_at"]) if "updated_at" in columns else None
            script = ScriptRow(name=name, command=command, code=code, language=language, schedule=schedule,
                               enabled=enabled, env=row["env"] or "")
            if created:
                script.created_at = created
            if updated or created:
                script.updated_at = updated or created  # type: ignore[assignment]
            session.add(script)
            session.flush()
            new_ids[old_id] = script.id
            record(session, actor, "script", script.id, "added", script.name, diff({}, audit_view(script)))
            result.scripts += 1
        if old.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='runs'").fetchone():
            for row in old.execute("SELECT * FROM runs ORDER BY id"):
                script_id = new_ids.get(row["script_id"])
                started = to_utc(row["started_at"]) or to_utc(row["finished_at"])
                if script_id is None or started is None:
                    continue  # a run of a deleted or skipped script, or one with no times at all
                session.add(RunRow(script_id=script_id, trigger="imported", started_at=started,
                                   finished_at=to_utc(row["finished_at"]), exit_code=row["exit_code"],
                                   stdout=row["stdout"] or "", stderr=row["stderr"] or ""))
                result.runs += 1
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        old.close()
    return result
