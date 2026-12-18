# web

`@script-runner/web`: the browser UI. React and [`@theyockaman/ui`](https://github.com/theYockaman/ui-kit) built by Vite on Node.js 20+. In development Vite serves
it on :5180 and proxies `/api`, `/health` and `/livez` to the API, so there is one origin and no CORS. Once built,
`script-runner-api` serves `dist/` at `/` (restart the API after building).

```sh
cd apps/web
npm install          # or npm ci once package-lock.json is committed
npm run dev          # http://127.0.0.1:5180, with `uv run script-runner-api` running in another terminal
npm run check        # tsc --noEmit, then vitest
npm run build        # type-check, then write dist/
npm run e2e:install  # once per machine: the Chromium build Playwright drives
npm run e2e          # build, then Playwright against the real API (see below)
```

## End-to-end tests

`npm run e2e` builds `dist/`, copies `configs/`, `content/` and `dist/` into a fresh root under `var/e2e/`, and
makes an admin there (`script_runner users create-admin`), and starts `script-runner-api` on :8098. Chromium then drives the UI
through the real API and database. Each run starts empty and never touches `var/data/`.

```sh
npx playwright test e2e/scripts.spec.ts --headed    # one file, with a visible browser
npx playwright test --ui                          # pick and watch tests interactively
npm run e2e:report                                # the HTML report (written on CI or with --reporter=html)
E2E_BASE_URL=http://127.0.0.1:8099 E2E_USERNAME=<admin> E2E_PASSWORD=... npx playwright test   # a running stack
```

Write a spec per page or feature in `e2e/`. Import `test` and `expect` from [e2e/fixtures.ts](e2e/fixtures.ts): it
signs each page in as the run's admin through the API, so the page has the real cookie (`test.use({ as: "staff" })`
for a staff user, `test.use({ as: null })` to start signed out), and `unique()` makes
titles that don't collide, since parallel tests share one database. Find elements by role and label
(`getByRole`, `getByLabel`), as a user would. Vitest in `tests/` stays the place for fast checks of logic.

`SCRIPT_RUNNER_API_URL=http://127.0.0.1:8097 npm run dev` points the dev proxy at another API. The Settings page (`#/settings`)
saves an API address in the browser; `VITE_SCRIPT_RUNNER_API_URL` sets the build's default address (the
[ios](../ios/README.md) and [android](../android/README.md) apps use it, since their page is not served by the API).

## Look and feel

Every page is built from `@theyockaman/ui` components, vendored in [vendor/](vendor/README.md), and follows ui-kit's
[design principles](https://github.com/theYockaman/ui-kit/blob/main/docs/design-principles.md): quiet surfaces with one
accent, navigation that never moves (a page you may not open is dimmed, not hidden), one primary button per screen, a
visible focus ring, and plain words. [src/styles.css](src/styles.css) holds only what the kit lacks; use its `--yk-*`
variables there, never raw colours. Light and dark follow the device unless someone picks one on Settings
([src/shell/theme.ts](src/shell/theme.ts)); check every page in both, and at phone width.

A few pieces are the app's own, because the kit's version does less: `ServerTable` (the kit's `DataTable` sorts and
filters only the rows it has), toasts that say when they close (Undo needs it), a confirm that starts on Cancel,
the palette's focus, and code blocks that follow a dark device.

## Add a page

1. Add its pattern to `ROUTES` in [src/shell/router.ts](src/shell/router.ts), who may see it to `ACCESS`, and where it
   is listed to `NAV`.
2. Write `src/views/<Name>.tsx` exporting a component that returns `<Page title="...">` ([src/shell/ui.tsx](src/shell/ui.tsx)).
   It gets the API, the user and the route from `useSession()`, and loads with `useLoad`.
3. Map the route to it in `PAGES` in [src/shell/App.tsx](src/shell/App.tsx). The build fails until you do.
4. If it calls a new feature, add a typed client in `src/api/<feature>-api.ts`.
5. For a list that can grow, use `ServerTable` from [src/shell/table.tsx](src/shell/table.tsx) with a `page()` method on
   the client, and page it on the server with `paginate` (`packages/script_runner/src/script_runner/core/paging.py`), as scripts do.
6. Offer the page's main action in the command palette with `useCommand("Add thing", run, "a")` (the key is
   optional). Pages in `NAV` are in the palette already.

## Folder contents

- [index.html](index.html) - The page Vite builds from; runs `public/theme.js`, then loads `src/main.tsx`.
- [public/](public/) - Copied into the build as is. `theme.js` applies the saved theme in `<head>`, before the first
  paint, so a dark choice never flashes light (it repeats `src/shell/theme.ts`; `tests/theme.test.ts` keeps them
  the same). `logo.svg`, `favicon.ico` and `apple-touch-icon.png` are Script Runner's icons, from the old app.
- [vendor/](vendor/README.md) - `@theyockaman/ui`, packed, and how to update it.
- [src/](src/README.md) - Entry point, shell, API clients and views.
- [tests/](tests/) - Vitest on happy-dom: the router, the API client, the table, toasts and Undo, and the pages through
  `App` against an in-memory fake API (`fake-api.ts`).
- [e2e/](e2e/) - Playwright specs against the real API, their shared fixtures, and their own `tsconfig.json`.
- [playwright.config.ts](playwright.config.ts) - Starts the throwaway API for the end-to-end tests; Chromium only.
- [vite.config.ts](vite.config.ts) - Dev server port and proxy, build output, test environment.
- [tsconfig.json](tsconfig.json) - Strict type-checking only (`noEmit`); Vite does the compiling.
