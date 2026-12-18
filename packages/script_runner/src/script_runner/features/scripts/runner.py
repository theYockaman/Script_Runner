"""Running a script: decide the command, start it in a thread, and record its output on its run as it
goes, then its exit code.

The API (Run now) and the worker (schedules) both call :func:`launch`. Each run gets its own database session, so
a run never shares one with the request or job that started it.
"""

from __future__ import annotations

import os
import re
import shlex
import subprocess
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from sqlalchemy import select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from script_runner.core.db import utc_now
from script_runner.core.logging import get_logger
from script_runner.features.notifications.service import NotificationsService
from script_runner.features.scripts.languages import (
    LANGUAGES,
    argv_for,
    detect_language,
    interpreter_available,
    normalize_newlines,
    parse_env_text,
)
from script_runner.features.scripts.live import run_live
from script_runner.features.scripts.models import RunRow, ScriptRow
from script_runner.features.users.models import UserRow

if TYPE_CHECKING:
    from script_runner.core.config import AppConfig
    from script_runner.core.lifecycle import App

log = get_logger("scripts")
# Settings variables (the database URL, SMTP password, ntfy token...) never reach a script's environment.
PRIVATE_ENV = re.compile(r"^SCRIPT_RUNNER_")
MISSING_MODULE = re.compile(r"ModuleNotFoundError: No module named '([^'.]+)")
_running: set[int] = set()
_running_lock = threading.Lock()


@dataclass(frozen=True)
class Resolved:
    """How to start a script: ``args`` (a list, or the raw command string when ``shell``), the folder to run in,
    the language, an inline file to delete afterwards, and ``error`` (exit code, message) when it can't start."""

    args: list[str] | str | None
    shell: bool
    cwd: Path
    lang: str | None
    cleanup: Path | None = None
    error: tuple[int, str] | None = None


def inline_folder(cfg: AppConfig) -> Path:
    """Where inline code is written for the length of a run."""
    return cfg.paths.var / "inline"


def python_packages(cfg: AppConfig) -> Path:
    """Where missing Python modules are installed for scripts (never into the app's own environment)."""
    return cfg.paths.var / "python-packages"


def _missing_interpreter(lang: str, python: str) -> str:
    """The error for a language whose interpreter isn't installed."""
    return f"Interpreter '{argv_for(lang, python)[0]}' for {LANGUAGES[lang].label} is not installed."


def convert_line_endings(path: Path) -> None:
    """Rewrite a script file's CRLF line endings as LF, best effort (a read-only file is left alone)."""
    try:
        content = path.read_bytes()
        if b"\r\n" in content:
            path.write_bytes(content.replace(b"\r\n", b"\n"))
    except OSError as exc:
        log.warning("scripts.line_endings", path=str(path), error=str(exc))


def resolve(cfg: AppConfig, script: ScriptRow, run_id: int) -> Resolved:
    """Decide how to run ``script``.

    - Inline code is written to a per-run file and run with its language's interpreter.
    - A file or command with a known language (chosen, or from the extension) runs as
      ``interpreter file args`` without a shell; the file must exist.
    - Anything else runs as the raw command string through the shell.
    """
    folder = cfg.scripts_folder
    folder.mkdir(parents=True, exist_ok=True)  # the folder inline code and commands run in
    python = cfg.scripts.python
    lang = script.language or None
    if script.code and script.code.strip():
        if not lang or lang not in LANGUAGES:
            return Resolved(None, False, folder, lang, error=(2, "Inline code needs a valid language"))
        if not interpreter_available(lang, python):
            return Resolved(None, False, folder, lang, error=(127, _missing_interpreter(lang, python)))
        path = inline_folder(cfg) / f"script_{script.id}_run_{run_id}{LANGUAGES[lang].extensions[0]}"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(normalize_newlines(script.code), encoding="utf-8", newline="\n")
        return Resolved([*argv_for(lang, python), str(path)], False, folder, lang, cleanup=path)

    command = (script.command or "").strip()
    try:
        tokens = shlex.split(command)
    except ValueError as exc:
        return Resolved(None, False, folder, lang, error=(2, f"Could not parse command: {exc}"))
    if not tokens:
        return Resolved(None, False, folder, lang, error=(2, "Script has neither a command nor inline code"))
    first = (folder / tokens[0]).resolve()
    lang = lang or detect_language(tokens[0])
    if lang is not None:
        if lang not in LANGUAGES:
            return Resolved(None, False, folder, lang, error=(2, f"Unknown language {lang!r}"))
        if not first.is_file():
            return Resolved(None, False, folder, lang, error=(2, f"Script file not found: {first}"))
        if not interpreter_available(lang, python):
            return Resolved(None, False, folder, lang, error=(127, _missing_interpreter(lang, python)))
        convert_line_endings(first)
        return Resolved([*argv_for(lang, python), str(first), *tokens[1:]], False, first.parent, lang)
    cwd = first.parent if first.parent.is_dir() else folder
    return Resolved(command, True, cwd, None)


def script_env(cfg: AppConfig, script: ScriptRow, lang: str | None) -> dict[str, str]:
    """The process environment for a run: this process's, minus the app's own settings, plus the script's
    ``KEY=VALUE`` lines. Python scripts can import helpers next to the other scripts and auto-installed modules."""
    env = {key: value for key, value in os.environ.items() if not PRIVATE_ENV.match(key)}
    env.update(parse_env_text(script.env))
    if lang == "python":
        paths = [str(cfg.scripts_folder), str(python_packages(cfg))]
        if env.get("PYTHONPATH"):
            paths.append(env["PYTHONPATH"])
        env["PYTHONPATH"] = os.pathsep.join(paths)
    return env


def install_module(cfg: AppConfig, module: str) -> tuple[bool, str]:
    """pip-install ``module`` into ``var/python-packages``; returns (worked, pip's error output)."""
    target = python_packages(cfg)
    target.mkdir(parents=True, exist_ok=True)
    result = subprocess.run([cfg.scripts.python, "-m", "pip", "install", "--target", str(target), module],
                            capture_output=True, text=True, check=False)
    return result.returncode == 0, result.stderr


def show_output(app: App, run_id: int, stdout: str, stderr: str) -> None:
    """Save what a run has printed so far. Best effort: a busy database must not stop the script."""
    try:
        with app.session() as session:
            session.execute(update(RunRow).where(RunRow.id == run_id, RunRow.finished_at.is_(None))
                            .values(stdout=stdout, stderr=stderr))
            session.commit()
    except SQLAlchemyError as exc:
        log.warning("scripts.show_output", run=run_id, error=type(exc).__name__)


def execute(app: App, script: ScriptRow, run_id: int) -> None:
    """Run ``script`` for run ``run_id`` and record the result. Python scripts that fail on a missing module get
    it installed and one retry, when ``scripts.auto_install_python_modules`` is on."""
    cfg = app.cfg
    exit_code, stdout, stderr = -1, "", ""
    resolved: Resolved | None = None
    try:
        resolved = resolve(cfg, script, run_id)
        if resolved.error:
            exit_code, stderr = resolved.error
        else:
            env = script_env(cfg, script, resolved.lang)
            for attempt in range(2):
                try:
                    exit_code, stdout, stderr = run_live(
                        resolved.args or "", shell=resolved.shell, cwd=resolved.cwd, env=env,
                        show=lambda out, err: show_output(app, run_id, out, err))
                except FileNotFoundError as exc:
                    exit_code, stdout, stderr = 127, "", f"Interpreter or command not found: {exc}"
                    break
                except PermissionError as exc:
                    exit_code, stdout, stderr = 126, "", f"Permission denied: {exc}"
                    break
                module = MISSING_MODULE.search(stderr or "")
                if (exit_code == 0 or attempt == 1 or resolved.lang != "python" or module is None
                        or not cfg.scripts.auto_install_python_modules):
                    break
                show_output(app, run_id, "", f"[script-runner] Installing {module.group(1)}, then trying again...")
                worked, pip_error = install_module(cfg, module.group(1))
                log.info("scripts.auto_install", module=module.group(1), worked=worked)
                if not worked:
                    stderr += (f"\n\n[script-runner] Failed to auto-install dependency "
                               f"'{module.group(1)}': {pip_error}")
                    break
    except Exception as exc:  # noqa: BLE001 - a run must always be recorded as finished
        log.exception("scripts.run_failed", script=script.id, run=run_id)
        exit_code, stderr = -1, str(exc)
    finally:
        if resolved is not None and resolved.cleanup is not None:
            resolved.cleanup.unlink(missing_ok=True)
        with app.session() as session:
            run = session.get(RunRow, run_id)
            if run is not None:
                run.exit_code, run.stdout, run.stderr = exit_code, stdout or "", stderr or ""
                run.finished_at = utc_now()
                session.commit()
                if exit_code != 0:
                    tell_admins_it_failed(app, session, script, run)
        log.info("scripts.run_done", script=script.id, run=run_id, exit_code=exit_code)


def tell_admins_it_failed(app: App, session: Session, script: ScriptRow, run: RunRow) -> None:
    """Notify every active admin that ``script`` failed, when it has just started failing: its first run, or the
    run before succeeded. A script that keeps failing (every minute, say) notifies once, not every time."""
    before = session.scalars(select(RunRow.exit_code).where(RunRow.script_id == script.id, RunRow.id < run.id,
                                                            RunRow.finished_at.is_not(None))
                             .order_by(RunRow.id.desc()).limit(1)).first()
    if before is not None and before != 0:
        return
    admins = list(session.scalars(select(UserRow.id).where(UserRow.active.is_(True), UserRow.role == "admin")
                                  .order_by(UserRow.id)))
    if admins:
        notices = NotificationsService(session, app.cfg.notifications)
        notices.notify(admins, "script.failed", f"{script.name} failed", f"Exit code {run.exit_code}",
                       link=f"#/scripts/{script.id}")


def is_running(script_id: int) -> bool:
    """Whether this process is running ``script_id`` right now."""
    with _running_lock:
        return script_id in _running


def launch(app: App, script_id: int, trigger: str, *, wait: bool = False) -> int | None:
    """Record a run of ``script_id`` and start it in a thread; returns the run's id, or None when there's no
    such script. ``wait`` runs it in this thread instead (tests and the CLI)."""
    with app.session() as session:
        script = session.get(ScriptRow, script_id)
        if script is None:
            return None
        run = RunRow(script_id=script_id, trigger=trigger)
        session.add(run)
        session.commit()
        run_id = run.id
        session.expunge(script)

    def work() -> None:
        """Run it, keeping the script in the running set meanwhile."""
        with _running_lock:
            _running.add(script_id)
        try:
            execute(app, script, run_id)
        finally:
            with _running_lock:
                _running.discard(script_id)

    if wait:
        work()
    else:
        threading.Thread(target=work, name=f"script-{script_id}-run-{run_id}").start()
    return run_id
