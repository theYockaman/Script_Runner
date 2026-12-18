"""REST routes for scripts under ``/api/scripts``, and ``/api/languages``.

Anyone signed in can read scripts and their runs. Adding, editing, deleting and running a script runs code on the
server, so those need an admin. Every add, edit and delete is in the audit log; ``/{id}/history`` shows a script's.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from script_runner.core.actor import Actor
from script_runner.core.lifecycle import App
from script_runner.core.paging import PAGE_QUERY, Page, PageQuery
from script_runner.core.web import DATABASE, current_app
from script_runner.features.audit.service import AuditService, Entry
from script_runner.features.scripts import runner
from script_runner.features.scripts.languages import LANGUAGES, interpreter_available
from script_runner.features.scripts.service import (
    Run,
    Script,
    ScriptChange,
    ScriptIn,
    ScriptsService,
)
from script_runner.features.users.auth import ADMIN, CURRENT_ACTOR, CURRENT_USER

router = APIRouter(prefix="/api/scripts", tags=["scripts"], dependencies=[CURRENT_USER])
languages_router = APIRouter(prefix="/api/languages", tags=["scripts"], dependencies=[CURRENT_USER])
routers = [router, languages_router]


def service(session: Session = DATABASE, actor: Actor = CURRENT_ACTOR,
            app: App = Depends(current_app)) -> ScriptsService:
    """A ScriptsService on this request's own session, acting as the signed-in user."""
    return ScriptsService(session, actor, app.cfg.timezone)


@languages_router.get("")
def list_languages(app: App = Depends(current_app)) -> list[dict[str, Any]]:
    """The languages scripts can use, and whether each interpreter is installed here."""
    return [{"id": lang.id, "label": lang.label, "extensions": list(lang.extensions),
             "available": interpreter_available(lang.id, app.cfg.scripts.python)} for lang in LANGUAGES.values()]


@router.get("")
def list_scripts(query: PageQuery = PAGE_QUERY, scripts: ScriptsService = Depends(service)) -> Page[Script]:
    """One page of scripts: ``?limit=&offset=``, ``sort=name|-name|created_at|-created_at`` (default by name)
    and ``q=`` to search names and commands."""
    return scripts.page(query)


@router.post("", status_code=201, dependencies=[ADMIN])
def add_script(script: ScriptIn, scripts: ScriptsService = Depends(service)) -> Script:
    """Add a script (admins only)."""
    try:
        return scripts.add(script)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/{script_id}")
def get_script(script_id: int, scripts: ScriptsService = Depends(service)) -> Script:
    """One script."""
    found = scripts.get(script_id)
    if found is None:
        raise HTTPException(status_code=404, detail="Script not found")
    return found


@router.patch("/{script_id}", dependencies=[ADMIN])
@router.put("/{script_id}", dependencies=[ADMIN], include_in_schema=False)  # the old app's verb, still a patch
def update_script(script_id: int, change: ScriptChange, scripts: ScriptsService = Depends(service)) -> Script:
    """Edit a script (admins only; send only what changes)."""
    try:
        updated = scripts.update(script_id, change)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Script not found")
    return updated


@router.delete("/{script_id}", status_code=204, dependencies=[ADMIN])
def delete_script(script_id: int, scripts: ScriptsService = Depends(service)) -> None:
    """Delete a script and its run history (admins only)."""
    if not scripts.delete(script_id):
        raise HTTPException(status_code=404, detail="Script not found")


@router.post("/{script_id}/run", status_code=202, dependencies=[ADMIN])
def run_now(script_id: int, app: App = Depends(current_app)) -> dict[str, Any]:
    """Start a run now (admins only). It runs in the background; poll ``/runs`` for the result."""
    run_id = runner.launch(app, script_id, "manual")
    if run_id is None:
        raise HTTPException(status_code=404, detail="Script not found")
    return {"status": "queued", "run_id": run_id}


@router.get("/{script_id}/runs")
def list_runs(script_id: int, query: PageQuery = PAGE_QUERY, scripts: ScriptsService = Depends(service)) -> Page[Run]:
    """One page of a script's runs, newest first, with their output."""
    return scripts.runs(script_id, query)


@router.get("/{script_id}/logs")
def logs(script_id: int, limit: int = Query(20, ge=1, le=200),
         scripts: ScriptsService = Depends(service)) -> list[Run]:
    """The latest runs as a plain list (the old app's endpoint)."""
    return scripts.runs(script_id, PageQuery(limit=limit, offset=0, sort="-started_at")).items


@router.get("/{script_id}/history")
def script_history(script_id: int, query: PageQuery = PAGE_QUERY, session: Session = DATABASE) -> Page[Entry]:
    """Who added, edited or deleted this script, newest first (kept after the script is deleted)."""
    return AuditService(session).page(query, entity="script", entity_id=script_id)
