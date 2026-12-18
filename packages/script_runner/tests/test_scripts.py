"""The scripts feature: fields, languages, running, schedules and the job, on a throwaway root."""

from __future__ import annotations

import os
import shutil
from datetime import UTC, datetime
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from script_runner.core.config import AppConfig
from script_runner.core.lifecycle import App
from script_runner.core.paging import PageQuery
from script_runner.features.audit.models import AuditRow
from script_runner.features.scripts import runner
from script_runner.features.scripts.languages import (
    LANGUAGES,
    check_source,
    detect_language,
    normalize_newlines,
    parse_env_text,
)
from script_runner.features.scripts.models import RunRow, ScriptRow
from script_runner.features.scripts.service import ScriptChange, ScriptIn, ScriptsService

needs_bash = pytest.mark.skipif(shutil.which("bash") is None, reason="bash is not installed")


def folder(cfg: AppConfig) -> Path:
    """The test root's scripts folder, made on first use."""
    path = cfg.scripts_folder
    path.mkdir(parents=True, exist_ok=True)
    return path


def run_once(app: App, script_id: int) -> RunRow:
    """Run a script in this thread and return its finished run."""
    run_id = runner.launch(app, script_id, "manual", wait=True)
    assert run_id is not None
    with app.session() as session:
        run = session.get(RunRow, run_id)
        assert run is not None
        return run


def test_parse_env_text() -> None:
    """KEY=VALUE lines: comments, blanks, export and one layer of quotes."""
    text = "# c\n\nA=1\nexport B = two \nC='three'\nD=\"4=4\"\nnot a pair\n=x\n"
    assert parse_env_text(text) == {"A": "1", "B": "two", "C": "three", "D": "4=4"}
    assert parse_env_text(None) == {}


def test_normalize_newlines() -> None:
    """CRLF and CR become LF, with one trailing newline."""
    assert normalize_newlines("a\r\nb\rc") == "a\nb\nc\n"
    assert normalize_newlines("") == ""


@pytest.mark.parametrize("lang", list(LANGUAGES))
def test_detect_language_each_extension(lang: str) -> None:
    """Every extension maps back to its language, in any case."""
    for ext in LANGUAGES[lang].extensions:
        assert detect_language(f"dir/job{ext}") == lang
        assert detect_language(f"JOB{ext.upper()}") == lang


def test_detect_language_unknown() -> None:
    """No extension, or an unknown one, means no language."""
    assert detect_language("run") is None
    assert detect_language("x.exe") is None


@pytest.mark.parametrize(("command", "code", "language"), [
    ("", "", None), ("a.sh", "echo", "bash"), (None, "print(1)", None), ("a.sh", None, "cobol"),
])
def test_check_source_rejects(command: str | None, code: str | None, language: str | None) -> None:
    """Neither, both, inline code without a language, and unknown languages are refused."""
    with pytest.raises(ValueError):
        check_source(command, code, language)


def test_check_source_normalises() -> None:
    """Commands are trimmed, code gets LF endings, "auto" means from the extension."""
    assert check_source("  a.sh ", None, "auto") == ("a.sh", None, None)
    assert check_source(None, "echo hi\r\n", "BASH") == ("", "echo hi\n", "bash")


async def test_service_add_update_delete_and_audit(session: Session) -> None:
    """Add, edit (checked as a whole) and delete; the audit log keeps variable names, never values."""
    scripts = ScriptsService(session)
    added = scripts.add(ScriptIn(name=" Backup ", command="backup.sh", schedule="0  2 * * *",
                                 env="TOKEN=secret-value"))
    assert added.name == "Backup" and added.schedule == "0 2 * * *" and added.next_run
    with pytest.raises(ValueError, match="not both"):
        scripts.update(added.id, ScriptChange(code="echo hi"))
    changed = scripts.update(added.id, ScriptChange(command="", code="echo hi", language="bash"))
    assert changed is not None and changed.command == "" and changed.code == "echo hi\n"
    assert scripts.update(added.id, ScriptChange(enabled=False)).next_run is None  # type: ignore[union-attr]
    with pytest.raises(ValueError, match="Schedule"):
        scripts.update(added.id, ScriptChange(schedule="61 * * * *"))
    assert scripts.delete(added.id) and not scripts.delete(added.id)
    entries = session.scalars(select(AuditRow).where(AuditRow.entity == "script")).all()
    assert [e.action for e in entries] == ["added", "changed", "changed", "deleted"]
    assert all("secret-value" not in str(e.changes) for e in entries)
    assert entries[0].changes["env_names"]["new"] == ["TOKEN"]


async def test_changing_only_a_variables_value_is_saved(session: Session) -> None:
    """The names stay the same, so the audit log says which changed, without either value."""
    scripts = ScriptsService(session)
    added = scripts.add(ScriptIn(name="x", command="echo", env="TOKEN=\nREPOS=*"))
    scripts.update(added.id, ScriptChange(env="TOKEN=secret-value\nREPOS=*"))
    session.expire_all()
    assert scripts.get(added.id).env == "TOKEN=secret-value\nREPOS=*"  # type: ignore[union-attr]
    scripts.update(added.id, ScriptChange(env="# a note\nTOKEN=secret-value\nREPOS=*"))  # saved, nothing to record
    session.expire_all()
    assert scripts.get(added.id).env.startswith("# a note")  # type: ignore[union-attr]
    entries = session.scalars(select(AuditRow).where(AuditRow.entity == "script")).all()
    assert [e.action for e in entries] == ["added", "changed"]
    assert entries[1].changes == {"env_changed": {"old": None, "new": ["TOKEN"]}}


async def test_inline_bash_runs_with_env_and_cleans_up(app: App, session: Session) -> None:
    """Inline code runs in the scripts folder with the script's variables; its temp file is removed."""
    if shutil.which("bash") is None:
        pytest.skip("bash is not installed")
    added = ScriptsService(session).add(ScriptIn(name="hi", code='echo "$GREETING from $(pwd)"', language="bash",
                                                 env="GREETING=hello"))
    folder(app.cfg)
    run = run_once(app, added.id)
    assert run.exit_code == 0, run.stderr
    assert run.stdout.strip() == f"hello from {app.cfg.scripts_folder.resolve()}"
    assert run.finished_at and not list(runner.inline_folder(app.cfg).glob("*"))


async def test_app_settings_never_reach_a_script(app: App, session: Session,
                                                 monkeypatch: pytest.MonkeyPatch) -> None:
    """SCRIPT_RUNNER_* variables (the database URL, passwords, tokens) are removed from a script's environment."""
    monkeypatch.setenv("SCRIPT_RUNNER_DATABASE_URL", "postgresql://u:hunter2@db/x")
    monkeypatch.setenv("OTHER_VAR", "kept")
    added = ScriptsService(session).add(ScriptIn(name="env", code="import os\nprint(sorted(os.environ))\n",
                                                 language="python"))
    folder(app.cfg)
    run = run_once(app, added.id)
    assert run.exit_code == 0, run.stderr
    assert "OTHER_VAR" in run.stdout and "SCRIPT_RUNNER_" not in run.stdout


@needs_bash
async def test_file_scripts_and_exit_codes(app: App, session: Session) -> None:
    """A file runs with its interpreter from the extension (no exec bit, CRLF fixed); exit codes are kept."""
    path = folder(app.cfg) / "fail.sh"
    path.write_bytes(b"echo out\r\necho err >&2\r\nexit 3\r\n")
    added = ScriptsService(session).add(ScriptIn(name="fail", command="fail.sh"))
    run = run_once(app, added.id)
    assert (run.exit_code, run.stdout.strip(), run.stderr.strip()) == (3, "out", "err")
    assert b"\r" not in path.read_bytes()


async def test_a_new_install_without_a_scripts_folder_still_runs(app: App, session: Session) -> None:
    """The scripts folder is made on the first run when it doesn't exist yet."""
    assert not app.cfg.scripts_folder.exists()
    added = ScriptsService(session).add(ScriptIn(name="py", code="print('ran')", language="python"))
    run = run_once(app, added.id)
    assert (run.exit_code, run.stdout) == (0, "ran\n"), run.stderr
    assert app.cfg.scripts_folder.is_dir()


async def test_unknown_extension_runs_through_the_shell(app: App, session: Session) -> None:
    """A plain command with no known extension runs through the shell, as before."""
    added = ScriptsService(session).add(ScriptIn(name="echo", command="echo plain && echo two"))
    folder(app.cfg)
    run = run_once(app, added.id)
    assert run.exit_code == 0 and run.stdout.split() == ["plain", "two"]


async def test_start_failures_are_recorded(app: App, session: Session) -> None:
    """A missing file is exit 2 and a missing interpreter 127, both with a message."""
    folder(app.cfg)
    scripts = ScriptsService(session)
    missing = run_once(app, scripts.add(ScriptIn(name="gone", command="gone.py")).id)
    assert missing.exit_code == 2 and "not found" in missing.stderr
    app.cfg.scripts.python = "no-such-python-here"
    none = run_once(app, scripts.add(ScriptIn(name="py", code="print(1)", language="python")).id)
    assert none.exit_code == 127 and "not installed" in none.stderr


async def test_python_imports_helpers_next_to_the_scripts(app: App, session: Session) -> None:
    """Inline Python can import a module that sits in the scripts folder."""
    (folder(app.cfg) / "helper_mod.py").write_text("VALUE = 42\n", encoding="utf-8")
    added = ScriptsService(session).add(ScriptIn(name="imp", code="import helper_mod\nprint(helper_mod.VALUE)\n",
                                                 language="python"))
    run = run_once(app, added.id)
    assert run.exit_code == 0 and run.stdout.strip() == "42", run.stderr


async def test_missing_module_is_not_installed_when_off(app: App, session: Session) -> None:
    """With auto-install off, a missing module fails the run without calling pip."""
    app.cfg.scripts.auto_install_python_modules = False
    calls: list[str] = []
    original = runner.install_module
    runner.install_module = lambda cfg, module: calls.append(module) or (True, "")  # type: ignore[assignment]
    try:
        folder(app.cfg)
        added = ScriptsService(session).add(ScriptIn(name="m", code="import not_a_real_module_xyz\n",
                                                     language="python"))
        run = run_once(app, added.id)
    finally:
        runner.install_module = original  # type: ignore[assignment]
    assert run.exit_code != 0 and "not_a_real_module_xyz" in run.stderr and calls == []


async def test_missing_module_is_installed_once_then_retried(app: App, session: Session,
                                                             monkeypatch: pytest.MonkeyPatch) -> None:
    """With auto-install on, the module is installed (faked here) into var/python-packages, then one retry."""
    def fake_install(cfg: AppConfig, module: str) -> tuple[bool, str]:
        """Write the module where real installs go, as pip would."""
        target = runner.python_packages(cfg)
        target.mkdir(parents=True, exist_ok=True)
        (target / f"{module}.py").write_text("OK = 'installed'\n", encoding="utf-8")
        return True, ""

    monkeypatch.setattr(runner, "install_module", fake_install)
    folder(app.cfg)
    added = ScriptsService(session).add(ScriptIn(name="m", code="import fresh_mod\nprint(fresh_mod.OK)\n",
                                                 language="python"))
    run = run_once(app, added.id)
    assert run.exit_code == 0 and run.stdout.strip() == "installed", run.stderr


async def test_runs_page_newest_first_and_delete_removes_them(app: App, session: Session) -> None:
    """Runs list newest first; deleting a script deletes its runs."""
    folder(app.cfg)
    scripts = ScriptsService(session)
    added = scripts.add(ScriptIn(name="r", command="echo x"))
    first, second = run_once(app, added.id), run_once(app, added.id)
    page = scripts.runs(added.id, PageQuery(limit=10))
    assert [r.id for r in page.items] == [second.id, first.id] and page.total == 2
    assert scripts.get(added.id).last_run.id == second.id  # type: ignore[union-attr]
    scripts.delete(added.id)
    assert session.scalars(select(RunRow)).all() == []


async def test_due_follows_cron_in_the_app_timezone(session: Session) -> None:
    """A script is due once per window that holds a scheduled minute, read in the configured zone."""
    scripts = ScriptsService(session, timezone="America/Chicago")
    daily = scripts.add(ScriptIn(name="daily", command="echo", schedule="0 2 * * *"))
    scripts.add(ScriptIn(name="off", command="echo", schedule="0 2 * * *", enabled=False))
    scripts.add(ScriptIn(name="manual", command="echo"))
    at = datetime(2026, 12, 14, 8, 0, 30, tzinfo=UTC)  # 02:00:30 in Chicago (UTC-6)
    assert scripts.due(datetime(2026, 12, 14, 7, 59, 30, tzinfo=UTC), at) == [daily.id]
    assert scripts.due(at, datetime(2026, 12, 14, 8, 1, 30, tzinfo=UTC)) == []


async def test_run_due_job_starts_due_scripts_once(app: App, session: Session) -> None:
    """The worker's job starts what is due since its last check, and nothing twice."""
    folder(app.cfg)
    every = ScriptsService(session).add(ScriptIn(name="every", command="echo tick", schedule="* * * * *"))
    soon = datetime.now(UTC).replace(second=0, microsecond=0)
    started = await app.jobs.run("scripts.run_due", {"now": (soon.replace(year=soon.year + 1)).isoformat(),
                                                     "wait": True})
    assert started == [every.id]
    assert await app.jobs.run("scripts.run_due", {"now": (soon.replace(year=soon.year + 1)).isoformat(),
                                                  "wait": True}) == []
    with app.session() as fresh:
        runs = fresh.scalars(select(RunRow).where(RunRow.script_id == every.id)).all()
    assert [(r.trigger, r.exit_code) for r in runs] == [("schedule", 0)]


async def test_scripts_folder_setting(cfg: AppConfig) -> None:
    """The folder defaults to content/scripts and can be set relative to the root or absolute."""
    assert cfg.scripts_folder == cfg.paths.content / "scripts"
    cfg.scripts.folder = Path("elsewhere")
    assert cfg.scripts_folder == cfg.root / "elsewhere"
    cfg.scripts.folder = Path(os.sep) / "srv" / "scripts"
    assert cfg.scripts_folder == Path(os.sep) / "srv" / "scripts"


def test_script_row_table_names() -> None:
    """The tables keep their names (the import command and migrations rely on them)."""
    assert ScriptRow.__tablename__ == "scripts" and RunRow.__tablename__ == "script_runs"
