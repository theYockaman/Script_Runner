"""Importing an old Script Runner data.db: scripts, runs, times and schedules converted, the old file untouched."""

from __future__ import annotations

import hashlib
import sqlite3
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from script_runner.core import cli
from script_runner.core.config import AppConfig
from script_runner.features.audit.models import AuditRow
from script_runner.features.scripts.legacy import (
    convert_schedule,
    convert_weekdays,
    import_legacy,
    to_utc,
)
from script_runner.features.scripts.models import RunRow, ScriptRow

# The old app's tables as SQLAlchemy 1.4 made them (DateTime columns hold naive America/Chicago times as text).
OLD_SCHEMA = """
CREATE TABLE scripts (id INTEGER NOT NULL PRIMARY KEY, name VARCHAR(200) NOT NULL, command TEXT NOT NULL,
    schedule VARCHAR(100), enabled BOOLEAN, env TEXT, language VARCHAR(32), code TEXT,
    created_at DATETIME, updated_at DATETIME);
CREATE TABLE runs (id INTEGER NOT NULL PRIMARY KEY, script_id INTEGER NOT NULL, started_at DATETIME,
    finished_at DATETIME, exit_code INTEGER, stdout TEXT, stderr TEXT);
"""
OLD_SCRIPTS = [
    (1, "Backup", "/app/scripts/backup.sh --full", "0 2 * * *", 1, "A=1", None, None, "2025-07-01 02:00:00.000000", None),
    (2, "Weekdays", "", "30 0 9 * * 0-4", 1, None, "python", "print('hi')\r\n", "2025-01-15 08:00:00", None),
    (3, "Broken schedule", "x.sh", "every day", 1, None, None, None, None, None),
    (5, "No source", "", None, 0, None, None, None, None, None),
]
OLD_RUNS = [
    (1, 1, "2025-07-01 02:00:00.250000", "2025-07-01 02:00:03", 0, "ok\n", ""),
    (2, 2, "2025-01-15 09:00:00", None, None, None, None),
    (3, 4, "2025-01-15 09:00:00", "2025-01-15 09:00:01", 1, "", "gone"),   # its script was deleted
]


@pytest.fixture
def old_db(tmp_path: Path) -> Path:
    """An old data.db with four scripts and three runs."""
    path = tmp_path / "data.db"
    with sqlite3.connect(path) as old:
        old.executescript(OLD_SCHEMA)
        old.executemany("INSERT INTO scripts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", OLD_SCRIPTS)
        old.executemany("INSERT INTO runs VALUES (?, ?, ?, ?, ?, ?, ?)", OLD_RUNS)
    old.close()
    return path


def test_times_become_utc_across_daylight_saving() -> None:
    """Chicago is UTC-5 in July and UTC-6 in January."""
    assert to_utc("2025-07-01 02:00:00.000000") == "2025-07-01T07:00:00Z"
    assert to_utc("2025-01-15 08:00:00") == "2025-01-15T14:00:00Z"
    assert to_utc(None) is None


@pytest.mark.parametrize(("old", "new"), [
    ("*", "*"), ("mon-fri", "mon-fri"), ("0", "mon"), ("6", "sun"), ("1-5", "tue,wed,thu,fri,sat"),
    ("0,6", "mon,sun"), ("*/2", "mon,wed,fri,sun"), ("sat,0", "sat,mon"),
])
def test_numeric_weekdays_keep_the_days_they_meant(old: str, new: str) -> None:
    """The old scheduler's Monday = 0 numbers become day names, which mean the same in both."""
    assert convert_weekdays(old) == new


def test_schedules_convert_with_notes() -> None:
    """Seconds are dropped (noted unless 0); weekday rewrites are noted; plain schedules pass unchanged."""
    assert convert_schedule("*/5 * * * *") == ("*/5 * * * *", [])
    assert convert_schedule("0 0 2 * * *") == ("0 2 * * *", [])
    new, notes = convert_schedule("30 0 9 * * 0-4")
    assert new == "0 9 * * mon,tue,wed,thu,fri" and len(notes) == 2
    assert convert_schedule("") == (None, [])
    with pytest.raises(ValueError):
        convert_schedule("every day")


def test_import_copies_scripts_and_runs(session: Session, old_db: Path) -> None:
    """Scripts and their runs arrive with UTC times; a bad schedule is imported disabled; the file is unchanged."""
    before = hashlib.sha256(old_db.read_bytes()).hexdigest()
    result = import_legacy(session, old_db)
    assert hashlib.sha256(old_db.read_bytes()).hexdigest() == before
    assert (result.scripts, result.runs) == (3, 2)
    scripts = {s.name: s for s in session.scalars(select(ScriptRow))}
    assert set(scripts) == {"Backup", "Weekdays", "Broken schedule"}
    backup, weekdays, broken = scripts["Backup"], scripts["Weekdays"], scripts["Broken schedule"]
    assert (backup.command, backup.schedule, backup.enabled, backup.env) == ("backup.sh --full", "0 2 * * *", True,
                                                                             "A=1")
    assert backup.created_at == "2025-07-01T07:00:00Z" == backup.updated_at
    assert (weekdays.code, weekdays.language, weekdays.schedule) == ("print('hi')\n", "python",
                                                                     "0 9 * * mon,tue,wed,thu,fri")
    assert (broken.schedule, broken.enabled) == (None, False)
    runs = session.scalars(select(RunRow).order_by(RunRow.id)).all()
    assert [(r.script_id, r.started_at, r.finished_at, r.exit_code, r.trigger) for r in runs] == [
        (backup.id, "2025-07-01T07:00:00Z", "2025-07-01T07:00:03Z", 0, "imported"),
        (weekdays.id, "2025-01-15T15:00:00Z", None, None, "imported")]
    assert any("No source" in w and "skipped" in w for w in result.warnings)
    assert any("every day" in w for w in result.warnings)
    assert any("Backup" in w and "/app/scripts/ removed" in w for w in result.warnings)
    actors = {(a.actor_name, a.via) for a in session.scalars(select(AuditRow))}
    assert actors == {("system", "import-legacy")}
    with pytest.raises(ValueError, match="already has scripts"):
        import_legacy(session, old_db)


def test_import_refuses_a_file_that_is_not_the_old_app(session: Session, tmp_path: Path) -> None:
    """Some other SQLite file is refused before anything is written."""
    other = tmp_path / "other.db"
    with sqlite3.connect(other) as db:
        db.execute("CREATE TABLE things (id INTEGER)")
    db.close()
    with pytest.raises(ValueError, match="isn't an old Script Runner database"):
        import_legacy(session, other)
    assert session.scalars(select(ScriptRow)).all() == []


def test_the_command(cfg: AppConfig, old_db: Path, monkeypatch: pytest.MonkeyPatch,
                     capsys: pytest.CaptureFixture[str]) -> None:
    """``script_runner import-legacy FILE`` reports what it copied and every warning; a missing file is exit 1."""
    monkeypatch.setenv("SCRIPT_RUNNER_ROOT", str(cfg.paths.root))
    monkeypatch.setenv("SCRIPT_RUNNER_USE_LOCAL_CONFIG", "false")
    assert cli.main(["import-legacy", str(old_db.parent / "missing.db")]) == 1
    assert cli.main(["import-legacy", str(old_db)]) == 0
    out = capsys.readouterr().out
    assert "imported 3 script(s) and 2 run(s)" in out and out.count("warning:") == 5
    assert cli.main(["import-legacy", str(old_db)]) == 1
    assert "already has scripts" in capsys.readouterr().out
