"""The scripts and script_runs tables."""

from __future__ import annotations

from sqlalchemy import Boolean, ForeignKey, Index, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from script_runner.core.db import Base, utc_now


class ScriptRow(Base):
    """One script: a file path or shell command, or inline code in a language, plus when to run it."""

    __tablename__ = "scripts"
    __table_args__ = {"sqlite_autoincrement": True}  # ids are never reused after a delete

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    command: Mapped[str] = mapped_column(Text, default="", server_default="")   # "" for inline code
    code: Mapped[str | None] = mapped_column(Text, nullable=True)               # inline source, or None
    language: Mapped[str | None] = mapped_column(Text, nullable=True)           # None: from the file extension
    schedule: Mapped[str | None] = mapped_column(Text, nullable=True)           # five-field cron, or None
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    env: Mapped[str] = mapped_column(Text, default="", server_default="")       # KEY=VALUE lines
    created_at: Mapped[str] = mapped_column(Text, default=utc_now)
    updated_at: Mapped[str] = mapped_column(Text, default=utc_now, onupdate=utc_now)


class RunRow(Base):
    """One run of a script: when it started and finished, its exit code and its output."""

    __tablename__ = "script_runs"
    __table_args__ = (Index("ix_script_runs_script", "script_id", "id"), {"sqlite_autoincrement": True})

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    script_id: Mapped[int] = mapped_column(ForeignKey("scripts.id", ondelete="CASCADE"))
    trigger: Mapped[str] = mapped_column(Text, default="manual", server_default="manual")  # manual | schedule
    started_at: Mapped[str] = mapped_column(Text, default=utc_now)
    finished_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    exit_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stdout: Mapped[str] = mapped_column(Text, default="", server_default="")
    stderr: Mapped[str] = mapped_column(Text, default="", server_default="")
