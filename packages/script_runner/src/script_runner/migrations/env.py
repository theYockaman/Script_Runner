"""Alembic environment: runs migrations on the connection ``script_runner.core.db`` hands over.

Run migrations with ``script_runner db ...`` (or ``script_runner.core.db.upgrade``), not the ``alembic`` command: there is no
``alembic.ini``, and the app's engine already knows where the database is.
"""

from __future__ import annotations

from alembic import context

from script_runner.core.db import Base, load_models


def run() -> None:
    """Configure Alembic with the app's models and run the migrations on the given connection."""
    connection = context.config.attributes.get("connection")
    if connection is None:
        raise RuntimeError("run migrations with `script_runner db upgrade`, not the alembic command")
    load_models()
    # Batch mode lets SQLite, which can't ALTER most things, change tables by copying them.
    context.configure(connection=connection, target_metadata=Base.metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


run()
