"""Migrations: fresh and 0.1.0 databases reach the latest revision, models match migrations, new ones generate."""

from __future__ import annotations

import shutil
import sqlite3
from pathlib import Path

import pytest
from sqlalchemy import inspect

from script_runner.core import cli
from script_runner.core import db as database
from script_runner.core.config import AppConfig
from script_runner.core.lifecycle import App, shutdown, startup
from script_runner.features.scripts.service import ScriptIn, ScriptsService
from script_runner.testing import on_postgres

# The newest migration file and the number after it, so these tests don't change with every new migration.
LATEST = max(path.name[:4] for path in (database.MIGRATIONS / "versions").glob("[0-9][0-9][0-9][0-9]_*.py"))
NEXT = f"{int(LATEST) + 1:04d}"

# What template 0.1.0's notes feature created, before migrations existed.
SCHEMA_0_1_0 = """
    CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    )
"""


async def test_fresh_database_is_on_the_latest_revision(app: App) -> None:
    """Startup migrates a new database to head, and the tables match the models exactly."""
    assert database.current(app.engine) == database.head() == LATEST
    assert database.differences(app.engine) == []


async def test_runs_on_the_database_the_run_asked_for(app: App, request: pytest.FixtureRequest) -> None:
    """``pytest --postgres`` really puts the app on Postgres; otherwise it's SQLite, never a real database."""
    if on_postgres(request):
        assert app.engine.dialect.name == "postgresql"
        assert (app.engine.url.database or "").startswith("script_runner_test_")  # a scratch database, never a real one
    else:
        assert app.engine.dialect.name == "sqlite"


async def test_database_from_0_1_0_is_adopted(cfg: AppConfig) -> None:
    """A database made by template 0.1.0 (before migrations) is adopted and brought to head like any other.
    Script Runner drops the template's example notes table on the way (migration 0005)."""
    if not cfg.db_url.startswith("sqlite"):
        pytest.skip("template 0.1.0 databases were always SQLite")
    cfg.paths.ensure()
    with sqlite3.connect(cfg.paths.db) as old:
        old.execute(SCHEMA_0_1_0)
        old.executemany("INSERT INTO notes (title, body) VALUES (?, ?)", [("Old", "kept"), ("Gone", "")])
        old.execute("DELETE FROM notes WHERE title = 'Gone'")
    old.close()
    app = await startup(cfg)
    try:
        assert database.current(app.engine) == database.head()
        assert database.differences(app.engine) == []
        assert "notes" not in inspect(app.engine).get_table_names()
        with app.session() as session:
            assert ScriptsService(session).add(ScriptIn(name="New", command="echo")).id == 1
    finally:
        await shutdown(app)


async def test_new_migrations_are_numbered_and_applied(app: App, tmp_path: Path) -> None:
    """A revision generated from models already in sync is empty, numbered next, and upgrades cleanly."""
    migrations = tmp_path / "migrations"
    shutil.copytree(database.MIGRATIONS, migrations, ignore=shutil.ignore_patterns("__pycache__"))
    generated = database.revision(app.engine, "nothing new", directory=migrations)
    assert generated.name == f"{NEXT}_nothing_new.py"
    text = generated.read_text()
    assert 'def upgrade() -> None:\n    """Apply this migration."""' in text
    assert "op." not in text.split("def upgrade", 1)[1]  # nothing to do: the models match the database
    assert f"down_revision = '{LATEST}'" in text
    database.upgrade(app.engine, directory=migrations)
    assert database.current(app.engine) == NEXT
    assert database.next_revision_id(migrations) == f"{int(NEXT) + 1:04d}"


def test_cli_db_upgrade_and_current(cfg: AppConfig, monkeypatch: pytest.MonkeyPatch,
                                    capsys: pytest.CaptureFixture[str]) -> None:
    """``script_runner db upgrade`` migrates the configured database and ``current`` reports it."""
    monkeypatch.setenv("SCRIPT_RUNNER_ROOT", str(cfg.paths.root))
    monkeypatch.setenv("SCRIPT_RUNNER_USE_LOCAL_CONFIG", "false")
    assert cli.main(["db", "upgrade"]) == 0
    assert cli.main(["db", "current"]) == 0
    assert capsys.readouterr().out.splitlines() == [f"database at {LATEST}", f"database at {LATEST}, latest is {LATEST}"]
