# vendor

- [theyockaman-ui-0.7.0-2eaf756.tgz](theyockaman-ui-0.7.0-2eaf756.tgz) - `@theyockaman/ui`
  ([ui-kit](https://github.com/theYockaman/ui-kit)) packed from branch `feat/login-username` at commit `2eaf756`:
  `main` (0.7.0, `4dfe886`) plus the username `LoginPage` and "no default logo" changes, not merged yet. Once that
  branch is merged, re-pack from `main`. The file name carries the commit.
  `package.json` installs it with `file:vendor/...`, and the Docker build copies this folder before `npm ci`.

## Update it

In a clean ui-kit checkout, on the commit you want:

```sh
npm ci && npm run build && npm pack -w @theyockaman/ui
cp theyockaman-ui-<version>.tgz <this app>/apps/web/vendor/theyockaman-ui-<version>-<commit>.tgz
```

Then `npm install ./vendor/<new file>` here, delete the old file, run `npm run check && npm run e2e`, and update
this README.
