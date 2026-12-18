# ScriptRunner container image. Build from the repository root:
#
#   docker build -f infra/Dockerfile -t script-runner-api .                    # the API, serving the built web UI
#   docker build -f infra/Dockerfile --target web-dev -t script-runner-web .   # the Vite dev server
#
# Stages: web-deps -> web-dev (Vite on :5180) -> web-build (apps/web/dist) -> api (FastAPI on :8099).
# The last stage is the default target. The api image also has every interpreter scripts can use: bash, Python
# (the image's own python3, not the app's environment), Node 24 + tsx, PowerShell 7, Ruby, Perl and PHP.

# ---- Web UI -------------------------------------------------------------------------------------
FROM node:24-slim AS web-deps
WORKDIR /web
COPY apps/web/package.json apps/web/package-lock.json ./
# ui-kit is vendored as a packed .tgz (apps/web/vendor/README.md); npm ci installs it from there.
COPY apps/web/vendor ./vendor
RUN --mount=type=cache,target=/root/.npm npm ci

# Hot-reload dev server. Compose bind-mounts apps/web over /web; SCRIPT_RUNNER_API_URL points the proxy at the API.
FROM web-deps AS web-dev
COPY apps/web ./
EXPOSE 5180
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

FROM web-dev AS web-build
RUN npm run build

# Node for scripts (not the web build): same Debian release as the api image, so glibc and libstdc++ match.
FROM node:24-bookworm-slim AS script-node

# ---- API ----------------------------------------------------------------------------------------
# Bookworm, pinned: plain python:3.12-slim follows Debian's newest release, which changes the Microsoft apt
# repository PowerShell comes from and the Debian package versions below.
FROM python:3.12-slim-bookworm AS api
COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /bin/uv

# Script interpreters: Ruby, PHP CLI and Perl from Debian; PowerShell 7 from Microsoft's Debian repository
# (amd64 and arm64); Node 24 from the official image (no curl | bash), then tsx for TypeScript. Git and Claude Code
# are for scripts that work on repositories; Claude Code needs a token in the script's own variables to do anything.
ENV DEBIAN_FRONTEND=noninteractive \
    POWERSHELL_TELEMETRY_OPTOUT=1 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates git ruby php-cli perl \
    && . /etc/os-release \
    && curl -fsSL -o /tmp/pmc.deb "https://packages.microsoft.com/config/debian/${VERSION_ID}/packages-microsoft-prod.deb" \
    && dpkg -i /tmp/pmc.deb && rm /tmp/pmc.deb \
    && apt-get update && apt-get install -y --no-install-recommends powershell \
    && rm -rf /var/lib/apt/lists/*
COPY --from=script-node /usr/local/bin/node /usr/local/bin/node
COPY --from=script-node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && npm install -g tsx @anthropic-ai/claude-code@2.1.347 && npm cache clean --force \
    && node --version && tsx --version && git --version && claude --version && ruby --version && php --version && perl --version | head -2 \
    && pwsh -NoProfile -NonInteractive -Command '$PSVersionTable.PSVersion.ToString()'

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/app/.venv \
    PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1
WORKDIR /app

# Third-party dependencies first, so source edits don't reinstall them. uv needs every workspace
# member's pyproject.toml to read the lock; keep this list in step with the root pyproject.toml.
COPY pyproject.toml uv.lock ./
COPY packages/utilities-kit/pyproject.toml packages/utilities-kit/
COPY packages/script_runner/pyproject.toml packages/script_runner/
COPY apps/api/pyproject.toml apps/api/
COPY apps/cli/pyproject.toml apps/cli/
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-workspace --package script-runner-api

# Then the app itself: the packages, the API, settings and content (configs/local is excluded by .dockerignore).
COPY packages packages
COPY apps/api apps/api
COPY apps/worker/main.py apps/worker/main.py
COPY configs configs
COPY content content
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --package script-runner-api
COPY --from=web-build /web/dist apps/web/dist

# Run as an unprivileged user; var/ (database, logs, inline script files, auto-installed Python modules) is the only
# writable folder and is a volume. Compose bind-mounts the scripts folder over content/scripts.
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin script_runner \
    && mkdir -p var/data var/logs && chown -R script_runner var
USER script_runner

# Listening beyond loopback needs an admin user: the API refuses to start until `script_runner users create-admin` has run.
ENV SCRIPT_RUNNER_ROOT=/app \
    SCRIPT_RUNNER_ENV=prod \
    SCRIPT_RUNNER_USE_LOCAL_CONFIG=false \
    SCRIPT_RUNNER_API_HOST=0.0.0.0 \
    SCRIPT_RUNNER_API_PORT=8099 \
    SCRIPT_RUNNER_SCRIPTS__PYTHON=/usr/local/bin/python3
VOLUME ["/app/var"]
EXPOSE 8099
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8099/livez', timeout=2)"]
CMD ["script-runner-api"]
