"""Running a process while reading what it prints, so a run's output can be shown before it ends."""

from __future__ import annotations

import codecs
import io
import locale
import os
import subprocess
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import IO

SAVE_EVERY = 1.0        # seconds between looks at the output
LIVE_LIMIT = 100_000    # how much of the end of each stream is shown while it runs; all of it is kept for the end


class Capture(threading.Thread):
    """Reads one of a process's streams as it arrives, as text with LF line endings (bad bytes become ``�``)."""

    def __init__(self, stream: IO[bytes]):
        """Start reading ``stream`` until it closes."""
        super().__init__(daemon=True)
        self._stream = stream
        self._parts: list[str] = []
        self.start()

    def run(self) -> None:
        """Keep what arrives, however little, until every holder of the stream has closed it."""
        decoder = io.IncrementalNewlineDecoder(
            codecs.getincrementaldecoder(locale.getpreferredencoding(False))("replace"), translate=True)
        while data := os.read(self._stream.fileno(), 65536):
            self._parts.append(decoder.decode(data))
        self._parts.append(decoder.decode(b"", final=True))

    def text(self) -> str:
        """Everything read so far."""
        return "".join(self._parts)

    def latest(self) -> str:
        """The end of it, from the start of a line when it is too long to show whole."""
        text = self.text()
        if len(text) <= LIVE_LIMIT:
            return text
        text = text[-LIVE_LIMIT:]
        return text[text.find("\n") + 1:]


def run_live(args: list[str] | str, *, shell: bool, cwd: Path, env: dict[str, str],
             show: Callable[[str, str], None]) -> tuple[int, str, str]:
    """Run ``args`` to the end and return ``(exit code, stdout, stderr)``. Meanwhile ``show(stdout, stderr)`` gets
    the latest output, at most once every ``SAVE_EVERY`` seconds and only when there is more of it."""
    with subprocess.Popen(args, shell=shell, cwd=cwd, env=env, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE) as process:
        assert process.stdout is not None and process.stderr is not None
        try:
            captures = (Capture(process.stdout), Capture(process.stderr))
            shown = ("", "")
            while any(capture.is_alive() for capture in captures):
                until = time.monotonic() + SAVE_EVERY
                for capture in captures:
                    capture.join(max(0.0, until - time.monotonic()))
                latest = (captures[0].latest(), captures[1].latest())
                if latest != shown and any(capture.is_alive() for capture in captures):
                    show(*latest)
                    shown = latest
            code = process.wait()
        except BaseException:
            process.kill()
            raise
        return code, captures[0].text(), captures[1].text()
