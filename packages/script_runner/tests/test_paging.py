"""Server-side paging: slices, sorting with a stable tiebreak, literal search, and refused sorts."""

from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from script_runner.core.paging import PageQuery, escape_like
from script_runner.features.scripts.service import ScriptIn, ScriptsService


@pytest.fixture
def scripts(session: Session) -> ScriptsService:
    """Twelve scripts: names "B 00".."B 11", every third one "A ...", one command with wildcards."""
    service = ScriptsService(session)
    for i in range(12):
        service.add(ScriptIn(name=f"{'A' if i % 3 == 0 else 'B'} {i:02d}",
                             command="echo 50% off_now" if i == 5 else "echo"))
    return service


def names(scripts: ScriptsService, **query: object) -> list[str]:
    """The names on one page."""
    return [s.name for s in scripts.page(PageQuery(**query)).items]


def test_pages_cover_everything_once(scripts: ScriptsService) -> None:
    """Walking the pages in any sort sees every script exactly once."""
    for sort in ("created_at", "-created_at", "name", "-name"):
        seen = []
        for offset in range(0, 12, 5):
            seen += names(scripts, limit=5, offset=offset, sort=sort)
        assert sorted(seen) == sorted(names(scripts, limit=50)) and len(set(seen)) == 12


def test_sorting_and_defaults(scripts: ScriptsService) -> None:
    """By name by default; newest first on request; the page reports what it applied."""
    page = scripts.page(PageQuery(limit=3))
    assert (page.total, page.sort) == (12, "name") and [s.name for s in page.items] == ["A 00", "A 03", "A 06"]
    assert names(scripts, limit=3, sort="-created_at") == ["B 11", "B 10", "A 09"]
    assert names(scripts, limit=2, sort="-name") == ["B 11", "B 10"]
    assert names(scripts, limit=5, offset=10) == ["B 10", "B 11"]
    with pytest.raises(HTTPException) as refused:
        scripts.page(PageQuery(sort="command"))
    assert refused.value.status_code == 422 and "created_at, name" in str(refused.value.detail)


def test_search_is_literal_and_case_insensitive(scripts: ScriptsService) -> None:
    """q matches names or commands, ignoring case; % and _ are plain characters; total counts the matches."""
    page = scripts.page(PageQuery(q="a 0"))
    assert page.total == 4 and [s.name for s in page.items] == ["A 00", "A 03", "A 06", "A 09"]
    assert names(scripts, q="50%") == ["B 05"]
    assert names(scripts, q="f_n") == ["B 05"]
    assert names(scripts, q="%") == ["B 05"] and names(scripts, q="_") == ["B 05"]
    assert scripts.page(PageQuery(q="nothing like this")).total == 0
    assert escape_like(r"a%b_c\d") == r"a\%b\_c\\d"
