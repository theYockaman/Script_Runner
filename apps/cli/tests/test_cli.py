"""The CLI against a fake server."""

from __future__ import annotations

import json

import httpx
import pytest
from script_runner_cli.main import main


def test_scripts_run_posts_and_logs_reads(capsys: pytest.CaptureFixture[str]) -> None:
    """``scripts run`` posts to the script's run URL; ``scripts logs`` reads its latest runs."""
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        """Record the request and answer like the API."""
        seen.append((request.method, request.url.path, dict(request.url.params)))
        if request.method == "POST":
            return httpx.Response(202, json={"status": "queued", "run_id": 9})
        return httpx.Response(200, json=[{"id": 9, "exit_code": 0}])

    assert main(["scripts", "run", "3"], httpx.MockTransport(handler)) == 0
    assert json.loads(capsys.readouterr().out)["run_id"] == 9
    assert main(["scripts", "logs", "3", "--limit", "2"], httpx.MockTransport(handler)) == 0
    assert json.loads(capsys.readouterr().out) == [{"id": 9, "exit_code": 0}]
    assert seen == [("POST", "/api/scripts/3/run", {}), ("GET", "/api/scripts/3/logs", {"limit": "2"})]


def test_token_is_sent_as_bearer(monkeypatch: pytest.MonkeyPatch) -> None:
    """``SCRIPT_RUNNER_TOKEN`` goes in the Authorization header, and nothing goes without it."""
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        """Record the Authorization header."""
        seen.append(request.headers.get("Authorization"))
        return httpx.Response(200, json={"ok": True})

    monkeypatch.delenv("SCRIPT_RUNNER_TOKEN", raising=False)
    assert main(["health"], httpx.MockTransport(handler)) == 0
    monkeypatch.setenv("SCRIPT_RUNNER_TOKEN", "tok_abc")
    assert main(["health"], httpx.MockTransport(handler)) == 0
    assert seen == [None, "Bearer tok_abc"]


def test_scripts_list_prints_the_page_items(capsys: pytest.CaptureFixture[str]) -> None:
    """``scripts list`` asks for one page with the search and sort given, and prints just its scripts."""
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        """Record the query and answer with a page."""
        seen.update(request.url.params)
        return httpx.Response(200, json={"items": [{"id": 2, "name": "Backup"}], "total": 1, "limit": 5,
                                         "offset": 0, "sort": "name", "q": "ba"})

    assert main(["scripts", "list", "--limit", "5", "--search", "ba", "--sort", "name"],
                httpx.MockTransport(handler)) == 0
    assert seen == {"limit": "5", "q": "ba", "sort": "name"}
    assert json.loads(capsys.readouterr().out) == [{"id": 2, "name": "Backup"}]


def test_server_error_exits_1() -> None:
    """An HTTP error is reported, not raised."""
    assert main(["health"], httpx.MockTransport(lambda _r: httpx.Response(500))) == 1
