"""``script-runner-cli``: call script-runner-api from a terminal. ``SCRIPT_RUNNER_URL`` picks the server, ``SCRIPT_RUNNER_TOKEN`` signs you in.

Make the token in the web UI (Account, API tokens). It acts as you, so keep it out of shell history and files you
share."""

from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any

import httpx


def client(transport: httpx.BaseTransport | None = None) -> httpx.Client:
    """An HTTP client for the configured server."""
    headers = {}
    if os.environ.get("SCRIPT_RUNNER_TOKEN"):
        headers["Authorization"] = f"Bearer {os.environ['SCRIPT_RUNNER_TOKEN']}"
    return httpx.Client(base_url=os.environ.get("SCRIPT_RUNNER_URL", "http://127.0.0.1:8099"),
                        headers=headers, timeout=30, transport=transport)


def call(http: httpx.Client, args: argparse.Namespace) -> Any:
    """Run one subcommand and return the decoded response."""
    if args.command == "health":
        response = http.get("/health")
    elif args.scripts == "run":
        response = http.post(f"/api/scripts/{args.id}/run")
    elif args.scripts == "logs":
        response = http.get(f"/api/scripts/{args.id}/logs", params={"limit": args.limit})
    else:
        params = {"limit": args.limit, "q": args.search, "sort": args.sort}
        response = http.get("/api/scripts", params={k: v for k, v in params.items() if v})
        response.raise_for_status()
        return response.json()["items"]
    response.raise_for_status()
    return response.json()


def main(argv: list[str] | None = None, transport: httpx.BaseTransport | None = None) -> int:
    """Parse arguments, call the API and print JSON."""
    parser = argparse.ArgumentParser(prog="script-runner-cli", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("health", help="Server health")
    scripts = commands.add_parser("scripts", help="Scripts").add_subparsers(dest="scripts", required=True)
    listing = scripts.add_parser("list", help="List scripts")
    listing.add_argument("--limit", type=int, default=50)
    listing.add_argument("--search", help="only scripts whose name or command contains this")
    listing.add_argument("--sort", help="name, -name, created_at or -created_at (default: by name)")
    run = scripts.add_parser("run", help="Start a script now (admins only); prints the run id")
    run.add_argument("id", type=int)
    logs = scripts.add_parser("logs", help="A script's latest runs, with their output")
    logs.add_argument("id", type=int)
    logs.add_argument("--limit", type=int, default=5)
    args = parser.parse_args(argv)
    try:
        with client(transport) as http:
            print(json.dumps(call(http, args), indent=2))
    except httpx.HTTPError as exc:
        print(f"script-runner-cli: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
