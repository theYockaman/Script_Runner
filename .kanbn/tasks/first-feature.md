---
created: 2026-11-25T00:00:00.000Z
updated: 2026-12-12T00:00:00.000Z
assigned: ''
progress: 0.9
tags:
  - m1
  - P1
---

# Build the first feature

Replace the `notes` example with the app's first real feature, end to end.

## Current state

The template ships `notes` as the worked example: a table, a service, REST routes, a job, two web pages and their
Vitest and Playwright tests.

## Scope

- In: one feature in `packages/script_runner/src/script_runner/features/`, its routes, its web pages and their tests.
- Out: authentication beyond the API key, deployment.

## Open questions

- What is the feature? Scripts: the old Script Runner app, rebuilt on the template (the `app-template` branch's
  pull request). Its design choices are listed there for Nathan to confirm; record them in [plan.md](../plan.md)
  under Decisions once confirmed.
- Keep `notes` as a second example, or delete it? Deleted; `scripts` is the example now.

## Sub-tasks

- [x] Copy `features/notes` to the new feature and rename inside it (`packages/script_runner/src/script_runner/features/README.md`)
- [x] Service and route tests in `packages/script_runner/tests/test_<feature>.py`
- [x] Web pages in `apps/web/src/views/`, routes in `src/shell/router.ts` and `src/main.ts`
- [x] A Playwright spec in `apps/web/e2e/<feature>.spec.ts`
- [x] Remove or keep `notes`, as decided

## Acceptance criteria

- [x] `uv run python scripts/ci/check.py --e2e` passes
- [ ] The root README's Status section says what the feature does

## Tests

- `uv run pytest packages/script_runner`
- `npm --prefix apps/web run check`
- `npm --prefix apps/web run e2e`

## Relations
