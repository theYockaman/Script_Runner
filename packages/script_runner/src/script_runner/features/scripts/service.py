"""Scripts logic on a database session: add, edit, delete and list scripts, read their runs, and find the
scheduled ones that are due. Routes, jobs and commands all call this. Every add, edit and delete is audited."""

from __future__ import annotations

from datetime import UTC, datetime

from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session
from utilities_kit.cron import CronError, CronExpression

from script_runner.core.actor import Actor
from script_runner.core.paging import Page, PageQuery, paginate
from script_runner.features.audit.service import diff, record
from script_runner.features.scripts.languages import check_source, parse_env_text
from script_runner.features.scripts.models import RunRow, ScriptRow

SORTS = {"name": ScriptRow.name, "created_at": ScriptRow.id}
SEARCH = (ScriptRow.name, ScriptRow.command)
RUN_SORTS = {"started_at": RunRow.id}
AUDITED = ("name", "command", "code", "language", "schedule", "enabled")


class ScriptIn(BaseModel):
    """What a caller sends to add a script: a command or file path, or inline code in a language."""

    name: str
    command: str | None = None
    code: str | None = None
    language: str | None = None
    schedule: str | None = None
    enabled: bool = True
    env: str = ""


class ScriptChange(BaseModel):
    """What a caller sends to edit a script: only the fields to change."""

    name: str | None = None
    command: str | None = None
    code: str | None = None
    language: str | None = None
    schedule: str | None = None
    enabled: bool | None = None
    env: str | None = None


class LastRun(BaseModel):
    """A script's latest run, for lists."""

    id: int
    started_at: str
    finished_at: str | None
    exit_code: int | None


class Script(BaseModel):
    """A stored script, with its next scheduled run (UTC) and its latest run."""

    id: int
    name: str
    command: str
    code: str | None
    language: str | None
    schedule: str | None
    enabled: bool
    env: str
    created_at: str
    updated_at: str
    next_run: str | None = None
    last_run: LastRun | None = None


class Run(BaseModel):
    """One run of a script."""

    id: int
    script_id: int
    trigger: str
    started_at: str
    finished_at: str | None
    exit_code: int | None
    stdout: str
    stderr: str


def check_schedule(schedule: str | None) -> str | None:
    """A five-field cron expression (or alias such as ``@daily``) tidied, or None for no schedule. ValueError
    for one that doesn't parse."""
    schedule = " ".join((schedule or "").split()) or None
    if schedule is None:
        return None
    try:
        CronExpression.parse(schedule)
    except CronError as exc:
        raise ValueError(f"Schedule: {exc}") from exc
    return schedule


def iso(moment: datetime) -> str:
    """A moment as UTC text in the app's stored format (``2026-12-09T20:15:00Z``)."""
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def next_run(row: ScriptRow, timezone: str, now: datetime | None = None) -> str | None:
    """When an enabled, scheduled script runs next, as UTC text; None when it never runs by itself."""
    if not row.enabled or not row.schedule:
        return None
    try:
        expr = CronExpression.parse(row.schedule)
    except CronError:
        return None
    return iso(expr.next_after(now or datetime.now(UTC), timezone))


def env_names(env: str | None) -> list[str]:
    """The variable names in ``KEY=VALUE`` lines: the audit log records these, never the values."""
    return sorted(parse_env_text(env))


def env_changed(before: str | None, after: str | None) -> list[str]:
    """The names of the variables added, removed or given another value: what the audit log says about them."""
    old, new = parse_env_text(before), parse_env_text(after)
    return sorted(name for name in old.keys() | new.keys() if old.get(name) != new.get(name))


def audit_view(row: ScriptRow) -> dict[str, object]:
    """What the audit log keeps about a script: its fields that are set, and only the names of its variables."""
    view: dict[str, object] = {name: getattr(row, name) for name in AUDITED if getattr(row, name) not in (None, "")}
    if names := env_names(row.env):
        view["env_names"] = names
    return view


def to_run(row: RunRow) -> Run:
    """The API's view of a stored run."""
    return Run.model_validate(row, from_attributes=True)


class ScriptsService:
    """Scripts on a session, as ``actor`` (the system, unless the caller says who). ``timezone`` is the one
    schedules are read in (``timezone`` in the settings)."""

    def __init__(self, session: Session, actor: Actor | None = None, timezone: str = "America/Chicago"):
        """Use the caller's own session on a migrated database; changes are audited as ``actor``."""
        self.session = session
        self.actor = actor or Actor.system("app")
        self.timezone = timezone

    def to_script(self, row: ScriptRow) -> Script:
        """The API's view of a stored script, with its next and latest runs."""
        latest = self.session.scalars(
            select(RunRow).where(RunRow.script_id == row.id).order_by(RunRow.id.desc()).limit(1)).first()
        script = Script.model_validate(row, from_attributes=True)
        script.next_run = next_run(row, self.timezone)
        if latest is not None:
            script.last_run = LastRun.model_validate(latest, from_attributes=True)
        return script

    def add(self, script: ScriptIn) -> Script:
        """Store a script and return it. ValueError when its name, source or schedule is invalid."""
        if not script.name.strip():
            raise ValueError("name must not be empty")
        command, code, language = check_source(script.command, script.code, script.language)
        row = ScriptRow(name=script.name.strip(), command=command, code=code, language=language,
                        schedule=check_schedule(script.schedule), enabled=script.enabled, env=script.env or "")
        self.session.add(row)
        self.session.flush()  # assigns the id the audit entry names
        record(self.session, self.actor, "script", row.id, "added", row.name, diff({}, audit_view(row)))
        self.session.commit()
        return self.to_script(row)

    def update(self, script_id: int, change: ScriptChange) -> Script | None:
        """Change the fields sent; None when there's no such script. The merged script is checked as a whole,
        and an edit that changes nothing is not recorded."""
        row = self.session.get(ScriptRow, script_id)
        if row is None:
            return None
        before, env = audit_view(row), row.env
        fields = change.model_dump(exclude_unset=True)
        name = fields.get("name", row.name)
        if name is None or not name.strip():
            raise ValueError("name must not be empty")
        command, code, language = check_source(fields.get("command", row.command), fields.get("code", row.code),
                                               fields.get("language", row.language))
        schedule = check_schedule(fields.get("schedule", row.schedule))
        row.name, row.command, row.code, row.language, row.schedule = name.strip(), command, code, language, schedule
        if fields.get("enabled") is not None:
            row.enabled = fields["enabled"]
        if "env" in fields:
            row.env = fields["env"] or ""
        changes = diff(before, audit_view(row))
        if names := env_changed(env, row.env):
            changes["env_changed"] = {"old": None, "new": names}
        if changes:
            record(self.session, self.actor, "script", row.id, "changed", row.name, changes)
        if changes or row.env != env:
            self.session.commit()
        else:
            self.session.rollback()
        return self.to_script(row)

    def get(self, script_id: int) -> Script | None:
        """One script, or None."""
        row = self.session.get(ScriptRow, script_id)
        return self.to_script(row) if row else None

    def list(self) -> list[Script]:
        """Every script, by name."""
        return [self.to_script(row) for row in self.session.scalars(select(ScriptRow).order_by(ScriptRow.name))]

    def page(self, query: PageQuery) -> Page[Script]:
        """One page of scripts, filtered and sorted as asked (by name by default)."""
        return paginate(self.session, select(ScriptRow), query, self.to_script, sorts=SORTS, search=SEARCH,
                        default_sort="name")

    def delete(self, script_id: int) -> bool:
        """Delete a script and its runs; returns whether it existed."""
        row = self.session.get(ScriptRow, script_id)
        if row is None:
            return False
        record(self.session, self.actor, "script", row.id, "deleted", row.name, diff(audit_view(row), {}))
        self.session.execute(delete(RunRow).where(RunRow.script_id == row.id))
        self.session.delete(row)
        self.session.commit()
        return True

    def runs(self, script_id: int, query: PageQuery) -> Page[Run]:
        """One page of a script's runs, newest first."""
        return paginate(self.session, select(RunRow).where(RunRow.script_id == script_id), query, to_run,
                        sorts=RUN_SORTS, default_sort="-started_at")

    def run(self, run_id: int) -> Run | None:
        """One run, or None."""
        row = self.session.get(RunRow, run_id)
        return to_run(row) if row else None

    def due(self, since: datetime, until: datetime) -> list[int]:
        """Enabled, scheduled scripts with a scheduled minute in ``(since, until]``, each once."""
        found = []
        for row in self.session.scalars(select(ScriptRow).where(ScriptRow.enabled.is_(True),
                                                                ScriptRow.schedule.is_not(None))):
            try:
                expr = CronExpression.parse(row.schedule or "")
            except CronError:
                continue
            if expr.next_after(since, self.timezone) <= until:
                found.append(row.id)
        return found

    def count(self) -> int:
        """How many scripts there are."""
        return self.session.scalar(select(func.count()).select_from(ScriptRow)) or 0
