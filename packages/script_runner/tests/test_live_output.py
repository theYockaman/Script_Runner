"""A run's output while it is still going: saved as it arrives, whole at the end, and safe with any bytes."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from script_runner.core.lifecycle import App
from script_runner.features.scripts import live, runner
from script_runner.features.scripts.models import RunRow
from script_runner.features.scripts.service import ScriptIn, ScriptsService

WAITS = """import os, sys, time
print("[progress] 1/2 First")
print("no newline yet", end="")
print("a warning", file=sys.stderr)
while not os.path.exists(os.environ["GATE"]):
    time.sleep(0.02)
print("\\ndone")
"""


def read(app: App, run_id: int) -> RunRow:
    """The run as another process (the API, say) sees it."""
    with app.session() as session:
        run = session.get(RunRow, run_id)
        assert run is not None
        return run


def python(code: str, shown: list[tuple[str, str]]) -> tuple[int, str, str]:
    """Run Python code with ``run_live``, collecting what it shows."""
    return live.run_live([sys.executable, "-u", "-c", code], shell=False, cwd=Path.cwd(), env=dict(os.environ),
                         show=lambda out, err: shown.append((out, err)))


async def test_output_is_saved_while_the_script_runs(app: App, session: Session, tmp_path: Path,
                                                     monkeypatch: pytest.MonkeyPatch) -> None:
    """Both streams show before the script ends, even a line it hasn't finished."""
    monkeypatch.setattr(live, "SAVE_EVERY", 0.05)
    gate = tmp_path / "gate"
    added = ScriptsService(session).add(ScriptIn(name="slow", code=WAITS, language="python", env=f"GATE={gate}"))
    run_id = runner.launch(app, added.id, "manual")
    assert run_id is not None
    try:
        until = time.monotonic() + 20
        while not ((run := read(app, run_id)).stdout.endswith("yet") and run.stderr) and time.monotonic() < until:
            time.sleep(0.02)
        assert (run.stdout, run.stderr) == ("[progress] 1/2 First\nno newline yet", "a warning\n")
        assert run.finished_at is None and run.exit_code is None
    finally:
        gate.touch()
    while (run := read(app, run_id)).finished_at is None and time.monotonic() < until:
        time.sleep(0.02)
    assert (run.exit_code, run.stdout) == (0, "[progress] 1/2 First\nno newline yet\ndone\n")


async def test_a_busy_database_does_not_stop_the_script(app: App, session: Session,
                                                        monkeypatch: pytest.MonkeyPatch) -> None:
    """Saving what it printed so far may fail; the run still ends with all of its output."""
    monkeypatch.setattr(live, "SAVE_EVERY", 0.02)
    tried: list[int] = []

    def busy(*args: object) -> None:
        """Fail as SQLite does when another process holds the database."""
        tried.append(1)
        raise OperationalError("update", {}, Exception("database is locked"))

    monkeypatch.setattr(runner, "update", busy)
    code = "import time\nprint(1)\ntime.sleep(0.5)\nprint(2)"
    added = ScriptsService(session).add(ScriptIn(name="busy", code=code, language="python"))
    run_id = runner.launch(app, added.id, "manual", wait=True)
    assert run_id is not None and tried
    run = read(app, run_id)
    assert (run.exit_code, run.stdout) == (0, "1\n2\n")


def test_everything_is_kept_but_only_the_end_is_shown(monkeypatch: pytest.MonkeyPatch) -> None:
    """More output than a pipe holds, on both streams at once, arrives whole; what is shown starts at a line."""
    monkeypatch.setattr(live, "SAVE_EVERY", 0.02)
    monkeypatch.setattr(live, "LIVE_LIMIT", 50)
    shown: list[tuple[str, str]] = []
    code, out, err = python("import sys, time\nfor i in range(30000):\n print('line', i)\n"
                            " print('bad', i, file=sys.stderr)\ntime.sleep(0.5)\nsys.exit(3)", shown)
    assert code == 3
    assert out.splitlines() == [f"line {i}" for i in range(30000)] and err.count("\n") == 30000
    assert shown[-1][0].endswith("line 29999\n")
    assert all(len(text) <= 50 and text.startswith("line") for text, _ in shown if text)


def test_odd_bytes_and_line_endings() -> None:
    """Bytes that aren't text don't lose the rest, and CRLF becomes LF."""
    assert python("import sys\nsys.stdout.buffer.write(b'a\\r\\nb\\xff caf\\xc3\\xa9')", []) == (0, "a\nb\ufffd caf\u00e9", "")
