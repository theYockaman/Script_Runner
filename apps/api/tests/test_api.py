"""The API end to end on a temporary root."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from script_runner.core.config import load_config
from script_runner.core.lifecycle import shutdown, startup
from script_runner.features.scripts import runner
from script_runner.features.users.service import UsersService
from script_runner.testing import Outbox
from script_runner_api.main import create_app

PASSWORD = "correct horse battery"
BROWSER = {"X-Requested-With": "script_runner"}


def make_client(tmp_path: Path, **overrides: object) -> TestClient:
    """A test client for an app rooted in ``tmp_path``."""
    for folder in ("content", "packages"):
        (tmp_path / folder).mkdir(exist_ok=True)
    cfg = load_config(tmp_path, use_local=False, **overrides)
    return TestClient(create_app(cfg))


def add_user(client: TestClient, username: str, role: str = "staff") -> None:
    """Create a user directly in the running app's database."""
    running = client.app.state.app
    with running.session() as session:
        UsersService(session, running.cfg.auth).create(username, PASSWORD, role)


def sign_in(client: TestClient, username: str, password: str = PASSWORD) -> dict[str, str]:
    """Sign in the way the mobile apps do and return the bearer header."""
    response = client.post("/api/auth/login", headers=BROWSER,
                           json={"username": username, "password": password, "bearer": True})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    """A started client signed in as an admin (a bearer session token on every request)."""
    with make_client(tmp_path) as started:
        add_user(started, "admin", "admin")
        started.headers.update(sign_in(started, "admin"))
        yield started


@pytest.fixture
def anonymous(tmp_path: Path) -> Iterator[TestClient]:
    """A started client that isn't signed in, on an app with an admin and a staff user."""
    with make_client(tmp_path) as started:
        add_user(started, "admin", "admin")
        add_user(started, "staff")
        yield started


def test_livez_and_health(client: TestClient) -> None:
    """Both answer; health sees the database and the scripts feature."""
    assert client.get("/livez").json() == {"ok": True}
    health = client.get("/health").json()
    assert health["ok"] and health["database"] == "ok"
    assert "scripts.run_due" in health["jobs"]


def test_scripts_crud_run_and_logs(client: TestClient) -> None:
    """Add, list, get, run, read the run's output, and delete through HTTP; the old PUT still edits."""
    created = client.post("/api/scripts", json={"name": "Hi", "code": "print('hello')", "language": "python"})
    assert created.status_code == 201, created.text
    script_id = created.json()["id"]
    assert [s["name"] for s in client.get("/api/scripts").json()["items"]] == ["Hi"]
    assert client.get(f"/api/scripts/{script_id}").json()["code"] == "print('hello')\n"
    assert client.put(f"/api/scripts/{script_id}", json={"name": "Hello"}).json()["name"] == "Hello"
    started = client.post(f"/api/scripts/{script_id}/run")
    assert started.status_code == 202 and started.json()["status"] == "queued"
    for _ in range(200):  # the run is on a thread of its own
        [run] = client.get(f"/api/scripts/{script_id}/logs").json()
        if run["finished_at"]:
            break
        time.sleep(0.05)
    assert (run["id"], run["exit_code"], run["stdout"], run["trigger"]) == (
        started.json()["run_id"], 0, "hello\n", "manual")
    assert client.get(f"/api/scripts/{script_id}/runs").json()["total"] == 1
    assert client.delete(f"/api/scripts/{script_id}").status_code == 204
    assert client.get(f"/api/scripts/{script_id}").status_code == 404
    assert client.post(f"/api/scripts/{script_id}/run").status_code == 404
    assert client.post("/api/scripts", json={"name": " ", "command": "x"}).status_code == 422
    assert client.post("/api/scripts", json={"name": "x", "code": "echo"}).status_code == 422  # no language
    assert client.post("/api/scripts", json={"name": "x", "command": "a", "schedule": "nope"}).status_code == 422


def test_languages_say_which_interpreters_are_here(client: TestClient) -> None:
    """Every language is listed with its extensions; Python is always available (the tests run on it)."""
    languages = {lang["id"]: lang for lang in client.get("/api/languages").json()}
    assert list(languages) == ["bash", "python", "node", "typescript", "powershell", "ruby", "perl", "php"]
    assert languages["python"]["extensions"] == [".py"] and languages["python"]["available"] is True


def test_staff_read_and_only_admins_change_or_run(anonymous: TestClient) -> None:
    """Running a script runs code on the server: staff can read scripts and runs; changes and runs need an admin."""
    staff, admin = sign_in(anonymous, "staff"), sign_in(anonymous, "admin")
    script = anonymous.post("/api/scripts", headers=admin, json={"name": "a", "command": "echo"}).json()
    assert anonymous.get("/api/scripts", headers=staff).json()["total"] == 1
    assert anonymous.get(f"/api/scripts/{script['id']}/logs", headers=staff).status_code == 200
    assert anonymous.get("/api/languages", headers=staff).status_code == 200
    assert anonymous.post("/api/scripts", headers=staff, json={"name": "b", "command": "echo"}).status_code == 403
    assert anonymous.patch(f"/api/scripts/{script['id']}", headers=staff, json={"name": "c"}).status_code == 403
    assert anonymous.post(f"/api/scripts/{script['id']}/run", headers=staff).status_code == 403
    assert anonymous.delete(f"/api/scripts/{script['id']}", headers=staff).status_code == 403
    assert anonymous.get(f"/api/scripts/{script['id']}", headers=staff).json()["name"] == "a"


def test_sign_in_is_required(anonymous: TestClient) -> None:
    """Without a sign-in, health and feature routes answer 401; livez and the sign-in status don't need one."""
    assert anonymous.get("/livez").status_code == 200
    assert anonymous.get("/api/auth/status").json() == {"users": True}
    for path in ("/health", "/api/scripts", "/api/languages", "/api/auth/me", "/api/users"):
        assert anonymous.get(path).status_code == 401, path
    for header in ("Bearer nope", "Bearer ses_nope", "Bearer tok_nope", "Basic YWRtaW46eA=="):
        assert anonymous.get("/api/scripts", headers={"Authorization": header}).status_code == 401
    anonymous.cookies.set("script_runner_session", "ses_nope")
    assert anonymous.get("/api/scripts").status_code == 401


def test_status_says_when_nobody_can_sign_in(tmp_path: Path) -> None:
    """A new app has no users: the sign-in page uses this to explain create-admin."""
    with make_client(tmp_path) as started:
        assert started.get("/api/auth/status").json() == {"users": False}


def test_cookie_sign_in_and_the_csrf_header(anonymous: TestClient) -> None:
    """The web UI's flow: an HttpOnly SameSite cookie; changes made with it need X-Requested-With."""
    login = {"username": "admin", "password": PASSWORD}
    assert anonymous.post("/api/auth/login", json=login).status_code == 403
    response = anonymous.post("/api/auth/login", json=login, headers=BROWSER)
    assert response.status_code == 200 and response.json() == {"user": response.json()["user"], "token": None}
    cookie = response.headers["set-cookie"]
    assert "script_runner_session=ses_" in cookie and "HttpOnly" in cookie and "SameSite=lax" in cookie
    assert "Secure" not in cookie  # plain http here; https requests get Secure

    assert anonymous.get("/api/auth/me").json()["username"] == "admin"
    assert anonymous.get("/api/scripts").status_code == 200
    assert anonymous.post("/api/scripts", json={"name": "Hi", "command": "echo"}).status_code == 403
    assert anonymous.post("/api/scripts", json={"name": "Hi", "command": "echo"}, headers=BROWSER).status_code == 201

    assert anonymous.post("/api/auth/logout", headers=BROWSER).status_code == 204
    assert anonymous.get("/api/auth/me").status_code == 401


def test_wrong_passwords_look_alike_and_lock_out(anonymous: TestClient) -> None:
    """Unknown user, wrong password and a locked name all get the same 401; the lockout holds the right password."""
    def attempt(username: str, password: str) -> httpx.Response:
        """One sign-in attempt."""
        return anonymous.post("/api/auth/login", headers=BROWSER, json={"username": username, "password": password})

    first = attempt("nobody", PASSWORD)
    assert first.status_code == 401 and first.json() == {"detail": "Wrong username or password"}
    for _ in range(5):
        assert attempt("staff", "wrong password").json() == first.json()
    locked = attempt("staff", PASSWORD)
    assert locked.status_code == 401 and locked.json() == first.json()
    assert attempt("admin", PASSWORD).status_code == 200


def test_bearer_sessions_and_personal_tokens(anonymous: TestClient) -> None:
    """Mobile sign-in returns a ses_ token and no cookie; a tok_ token works until revoked; neither needs the
    browser header."""
    response = anonymous.post("/api/auth/login", headers=BROWSER,
                              json={"username": "staff", "password": PASSWORD, "bearer": True})
    session = {"Authorization": f"Bearer {response.json()['token']}"}
    assert response.json()["token"].startswith("ses_") and "set-cookie" not in response.headers
    assert anonymous.get("/api/scripts", headers=session).status_code == 200

    created = anonymous.post("/api/auth/tokens", json={"name": "laptop"}, headers=session).json()
    token = {"Authorization": f"Bearer {created['token']}"}
    assert anonymous.get("/api/scripts", headers=token).status_code == 200
    listed = anonymous.get("/api/auth/tokens", headers=session).json()
    assert [t["name"] for t in listed] == ["laptop"] and "token" not in listed[0]

    assert anonymous.post("/api/auth/logout", headers=token).status_code == 204  # a token isn't a session
    assert anonymous.get("/api/scripts", headers=token).status_code == 200
    assert anonymous.delete(f"/api/auth/tokens/{created['info']['id']}", headers=session).status_code == 200
    assert anonymous.get("/api/scripts", headers=token).status_code == 401
    assert anonymous.post("/api/auth/logout", headers=session).status_code == 204
    assert anonymous.get("/api/scripts", headers=session).status_code == 401


def test_changing_your_password_signs_out_your_other_sessions(anonymous: TestClient) -> None:
    """The session that changed it stays signed in; the others end; the current password must be right."""
    here, elsewhere = sign_in(anonymous, "staff"), sign_in(anonymous, "staff")
    wrong = anonymous.post("/api/auth/password", headers=here, json={"current": "nope", "new": "a new password!"})
    assert wrong.status_code == 422
    short = anonymous.post("/api/auth/password", headers=here, json={"current": PASSWORD, "new": "short"})
    assert short.status_code == 422
    changed = anonymous.post("/api/auth/password", headers=here, json={"current": PASSWORD, "new": "a new password!"})
    assert changed.status_code == 204
    assert anonymous.get("/api/auth/me", headers=here).status_code == 200
    assert anonymous.get("/api/auth/me", headers=elsewhere).status_code == 401
    assert sign_in(anonymous, "staff", "a new password!")


def test_only_admins_manage_users(anonymous: TestClient) -> None:
    """Staff get 403 on /api/users; an admin adds, promotes, deactivates and resets; the last admin stays."""
    staff, admin = sign_in(anonymous, "staff"), sign_in(anonymous, "admin")
    assert anonymous.get("/api/users", headers=staff).status_code == 403
    assert anonymous.post("/api/users", headers=staff, json={"username": "x", "password": PASSWORD}).status_code == 403

    assert [u["username"] for u in anonymous.get("/api/users", headers=admin).json()] == ["admin", "staff"]
    added = anonymous.post("/api/users", headers=admin, json={"username": "Dana", "password": PASSWORD})
    assert added.status_code == 201 and added.json()["role"] == "staff"
    dana = added.json()["id"]
    assert anonymous.post("/api/users", headers=admin, json={"username": "dana", "password": PASSWORD}).status_code == 422
    dana_session = sign_in(anonymous, "dana")
    assert anonymous.patch(f"/api/users/{dana}", headers=admin, json={"active": False}).json()["active"] is False
    assert anonymous.get("/api/auth/me", headers=dana_session).status_code == 401
    assert anonymous.patch("/api/users/999", headers=admin, json={"active": False}).status_code == 404

    admin_id = anonymous.get("/api/auth/me", headers=admin).json()["id"]
    assert anonymous.patch(f"/api/users/{admin_id}", headers=admin, json={"role": "staff"}).status_code == 422
    reset = anonymous.post(f"/api/users/{dana}/password", headers=admin, json={"password": "reset by admin!"})
    assert reset.status_code == 204


def test_exposed_api_needs_an_admin(tmp_path: Path) -> None:
    """On a non-loopback host the API won't start until an active admin exists."""
    with pytest.raises(RuntimeError, match="create-admin"), make_client(tmp_path, api_host="0.0.0.0"):
        pass

    async def add_admin() -> None:
        """Make the first admin the way `script_runner users create-admin` does."""
        running = await startup(load_config(tmp_path, use_local=False))
        with running.session() as session:
            UsersService(session).create("admin", PASSWORD, "admin")
        await shutdown(running)

    asyncio.run(add_admin())
    with make_client(tmp_path, api_host="0.0.0.0") as started:
        assert started.get("/livez").status_code == 200


async def test_concurrent_requests_each_get_their_own_answer(tmp_path: Path) -> None:
    """Many requests at once on the thread pool never see each other's rows or ids (issue #3)."""
    with make_client(tmp_path) as started:
        add_user(started, "admin", "admin")
        transport = httpx.ASGITransport(app=started.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test",
                                     headers=sign_in(started, "admin")) as http:
            seeded = [(await http.post("/api/scripts", json={"name": f"seed {i}", "command": "echo"})).json()
                      for i in range(20)]

            async def add(i: int) -> tuple[str, httpx.Response]:
                """Add a script and keep the name it was sent with."""
                name = f"script {i}"
                return name, await http.post("/api/scripts", json={"name": name, "command": f"echo {name}"})

            async def get(script: dict) -> tuple[dict, httpx.Response]:
                """Read one seeded script back."""
                return script, await http.get(f"/api/scripts/{script['id']}")

            for _ in range(3):
                adds = [add(i) for i in range(60)]
                gets = [get(script) for script in seeded * 3]
                lists = [http.get("/api/scripts", params={"limit": 200}) for _ in range(30)]
                results = await asyncio.gather(*adds, *gets, *lists)
                for name, response in results[:60]:
                    assert response.status_code == 201, response.text
                    assert response.json()["name"] == name
                for script, response in results[60:60 + len(gets)]:
                    assert response.status_code == 200, response.text
                    assert response.json() == script
                for response in results[60 + len(gets):]:
                    assert response.status_code == 200, response.text


def test_a_failing_script_notifies_the_admins_on_their_channels(tmp_path: Path, outbox: Outbox) -> None:
    """A script that starts failing tells every admin in the app and, after the worker's job, by email and push;
    staff aren't told, and failing again doesn't notify again."""
    channels = {"public_url": "https://script_runner.example.com",
                "email": {"host": "smtp.example.com", "from_address": "app@example.com"},
                "push": {"server": "https://ntfy.example.com"}}
    with make_client(tmp_path, notifications=channels) as started:
        add_user(started, "admin", "admin")
        add_user(started, "staff")
        admin, staff = sign_in(started, "admin"), sign_in(started, "staff")
        assert started.get("/api/notifications/preferences", headers=admin).json()["available"] == {
            "email": True, "push": True}
        prefs = {"email": True, "email_address": "admin@example.com", "push": True, "ntfy_topic": "admin-topic"}
        assert started.put("/api/notifications/preferences", headers=admin, json=prefs).status_code == 200
        bad = started.put("/api/notifications/preferences", headers=admin, json={"push": True})
        assert bad.status_code == 422

        script = started.post("/api/scripts", headers=admin,
                              json={"name": "Backup", "code": "raise SystemExit(3)", "language": "python"}).json()
        running = started.app.state.app
        for _ in range(2):
            run_id = runner.launch(running, script["id"], "manual", wait=True)
            assert run_id is not None
        assert started.get("/api/notifications/unread", headers=staff).json() == {"count": 0}
        assert started.get("/api/notifications/unread", headers=admin).json() == {"count": 1}
        [notice] = started.get("/api/notifications", headers=admin).json()
        assert (notice["title"], notice["body"], notice["link"]) == (
            "Backup failed", "Exit code 3", f"#/scripts/{script['id']}")

        assert asyncio.run(running.jobs.run("notifications.deliver"))["sent"] == 2
        assert sorted((o.channel, o.to) for o in outbox.sent) == [
            ("email", "admin@example.com"), ("push", "admin-topic")]
        assert {o.url for o in outbox.sent} == {f"https://script_runner.example.com/#/scripts/{script['id']}"}

        assert started.post(f"/api/notifications/{notice['id']}/read", headers=staff).status_code == 404
        assert started.post(f"/api/notifications/{notice['id']}/read", headers=admin).status_code == 204
        assert started.get("/api/notifications/unread", headers=admin).json() == {"count": 0}
        assert started.get("/api/notifications").status_code == 401


def test_scripts_page_through_sort_and_search(client: TestClient) -> None:
    """``/api/scripts`` pages, sorts by allowed columns only, and searches names and commands literally."""
    for i in range(7):
        client.post("/api/scripts", json={"name": f"Item {i}", "command": "echo 100% sure" if i == 3 else "echo"})
    page = client.get("/api/scripts", params={"limit": 3}).json()
    assert (page["total"], page["limit"], page["offset"], page["sort"]) == (7, 3, 0, "name")
    assert [s["name"] for s in page["items"]] == ["Item 0", "Item 1", "Item 2"]
    last = client.get("/api/scripts", params={"limit": 3, "offset": 6, "sort": "-created_at"}).json()
    assert [s["name"] for s in last["items"]] == ["Item 0"]
    assert client.get("/api/scripts", params={"q": "100%"}).json()["total"] == 1
    assert client.get("/api/scripts", params={"q": "%"}).json()["total"] == 1   # a literal %, not "anything"
    assert client.get("/api/scripts", params={"sort": "command"}).status_code == 422
    assert client.get("/api/scripts", params={"limit": 0}).status_code == 422
    assert client.get("/api/scripts", params={"limit": 201}).status_code == 422


def test_editing_a_script_and_its_history(anonymous: TestClient) -> None:
    """PATCH edits a script; any signed-in user sees its history, which names who did it and how; the whole log
    is for admins only."""
    admin, staff = sign_in(anonymous, "admin"), sign_in(anonymous, "staff")
    script = anonymous.post("/api/scripts", headers=admin, json={"name": "Backup", "command": "backup.sh"}).json()
    assert anonymous.patch(f"/api/scripts/{script['id']}", headers=admin, json={"name": " "}).status_code == 422
    assert anonymous.patch("/api/scripts/999", headers=admin, json={"name": "x"}).status_code == 404
    edited = anonymous.patch(f"/api/scripts/{script['id']}", headers=admin, json={"name": "Nightly"})
    assert edited.status_code == 200
    assert {k: v for k, v in edited.json().items() if k != "updated_at"} == {
        **{k: v for k, v in script.items() if k != "updated_at"}, "name": "Nightly"}

    token = anonymous.post("/api/auth/tokens", headers=admin, json={"name": "cli"}).json()["token"]
    assert anonymous.delete(f"/api/scripts/{script['id']}",
                            headers={"Authorization": f"Bearer {token}"}).status_code == 204

    history = anonymous.get(f"/api/scripts/{script['id']}/history", headers=staff).json()
    assert history["total"] == 3 and history["sort"] == "-at"
    assert [(e["action"], e["actor_name"], e["via"]) for e in history["items"]] == [
        ("deleted", "admin", f"token {token[:12]}"), ("changed", "admin", "app"), ("added", "admin", "app")]
    assert history["items"][1]["changes"] == {"name": {"old": "Backup", "new": "Nightly"}}

    assert anonymous.get("/api/audit", headers=staff).status_code == 403
    log = anonymous.get("/api/audit", headers=admin, params={"entity": "token"}).json()
    assert [(e["action"], e["label"]) for e in log["items"]] == [("added", "cli (admin)")]
    assert token not in anonymous.get("/api/audit", headers=admin, params={"limit": 200}).text
    assert anonymous.get("/api/audit", headers=admin, params={"sort": "changes"}).status_code == 422


def test_a_cookie_session_is_recorded_as_web(anonymous: TestClient) -> None:
    """The web UI's changes say "web"; admin account changes are recorded with old and new values."""
    assert anonymous.post("/api/auth/login", headers=BROWSER,
                          json={"username": "admin", "password": PASSWORD}).status_code == 200
    staff = next(u for u in anonymous.get("/api/users").json() if u["username"] == "staff")
    assert anonymous.patch(f"/api/users/{staff['id']}", headers=BROWSER, json={"role": "admin"}).status_code == 200
    [entry] = anonymous.get("/api/audit", params={"entity": "user", "entity_id": staff["id"],
                                                  "q": "changed"}).json()["items"]
    assert (entry["actor_name"], entry["via"], entry["label"]) == ("admin", "web", "staff")
    assert entry["changes"] == {"role": {"old": "staff", "new": "admin"}}
