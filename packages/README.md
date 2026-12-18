# packages

The shared libraries and the app layer, kept apart from the entry points in `apps/`. Python packages are members
of the uv workspace defined in the root `pyproject.toml`. Layers import only to the
right: `apps -> script_runner -> utilities-kit`.

## Folder contents

- [utilities-kit/](utilities-kit/README.md) - `script-runner-utilities-kit` (`utilities_kit`): everything that knows
  nothing about the app: layered TOML config and JSON logging, standard library only.
- [script_runner/](script_runner/README.md) - The app layer: `core/` (config, paths, database, lifecycle, jobs, CLI) and
  `features/` (one folder per domain, found by convention).

## Rules

- utilities-kit never imports script_runner. `script_runner` is the only package that knows what the app is.
- Each package has its own `pyproject.toml`, `README.md`, `src/` and `tests/`.
- Add a utilities-kit module only when it is free of app concepts, with its tests next to the others.
