"""The languages scripts can be written in, and the helpers that read a script's fields and environment."""

from __future__ import annotations

import os
import shutil
from dataclasses import dataclass


@dataclass(frozen=True)
class Language:
    """A language: its label, file extensions (the first names inline files) and the command that runs a file."""

    id: str
    label: str
    extensions: tuple[str, ...]
    argv: tuple[str, ...]


LANGUAGES: dict[str, Language] = {lang.id: lang for lang in (
    Language("bash", "Bash", (".sh", ".bash"), ("bash",)),
    Language("python", "Python", (".py",), ("python3", "-u")),
    Language("node", "Node.js", (".js", ".mjs", ".cjs"), ("node",)),
    Language("typescript", "TypeScript", (".ts", ".mts"), ("tsx",)),
    Language("powershell", "PowerShell", (".ps1",), ("pwsh", "-NoProfile", "-NonInteractive", "-File")),
    Language("ruby", "Ruby", (".rb",), ("ruby",)),
    Language("perl", "Perl", (".pl",), ("perl",)),
    Language("php", "PHP", (".php",), ("php",)),
)}


def argv_for(lang: str, python: str = "python3") -> list[str]:
    """The command that runs a file in ``lang``; Python uses the configured interpreter."""
    argv = list(LANGUAGES[lang].argv)
    if lang == "python":
        argv[0] = python
    return argv


def interpreter_available(lang: str, python: str = "python3") -> bool:
    """Whether the interpreter for ``lang`` is on this machine's PATH."""
    return shutil.which(argv_for(lang, python)[0]) is not None


def detect_language(path: str) -> str | None:
    """The language for a file path from its extension, or None when it is unknown."""
    ext = os.path.splitext(path)[1].lower()
    if not ext:
        return None
    for lang in LANGUAGES.values():
        if ext in lang.extensions:
            return lang.id
    return None


def normalize_newlines(text: str) -> str:
    """CRLF and CR become LF, with a trailing newline (a shebang line ending in CR breaks bash)."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if text and not text.endswith("\n"):
        text += "\n"
    return text


def parse_env_text(env_text: str | None) -> dict[str, str]:
    """``KEY=VALUE`` lines as a dict. Blank lines, ``#`` comments and lines without ``=`` are skipped; an
    ``export `` prefix and one layer of matching quotes around the value are removed."""
    result: dict[str, str] = {}
    for raw in (env_text or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key:
            result[key] = value
    return result


def check_source(command: str | None, code: str | None, language: str | None) -> tuple[str, str | None, str | None]:
    """Normalise and cross-check what a script runs: a command or file path, or inline code in a language.

    Returns ``(command, code, language)``: command is ``""`` for inline code, code is LF-normalised or None, and
    language is a ``LANGUAGES`` id or None (from the file extension). Raises ``ValueError`` with a message for
    the user when the combination is invalid.
    """
    command = (command or "").strip()
    code = normalize_newlines(code) if code and code.strip() else None
    language = (language or "").strip().lower() or None
    if language == "auto":
        language = None
    if language is not None and language not in LANGUAGES:
        raise ValueError(f"Unknown language {language!r}. Valid languages: {', '.join(LANGUAGES)}")
    if command and code:
        raise ValueError("Provide either a command/file path or inline code, not both")
    if not command and not code:
        raise ValueError("Provide a command/file path or inline code")
    if code and language is None:
        raise ValueError("Inline code needs a language (only file paths can use their extension)")
    return command, code, language
