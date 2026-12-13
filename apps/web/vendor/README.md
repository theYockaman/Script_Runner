# vendor

- [ui-kit-tokens-1fbb538.css](ui-kit-tokens-1fbb538.css) - The design tokens of `@theyockaman/ui`
  ([ui-kit](https://github.com/theYockaman/ui-kit)), built from `main` at commit `1fbb538` (the design-principles
  merge). ui-kit hasn't released it yet (its package still says 0.6.0); when it does, rebuild from the release tag
  and name the file after it. It holds CSS variables only (`--yk-color-*`, `--yk-space-*`, `--yk-text-*`, `--yk-radius-*`, shadows, fonts,
  motion), follows the system's light or dark mode, and `data-theme="light"` or `"dark"` on an element forces one.
  [src/styles.css](../src/styles.css) imports it and maps the app's own variables onto it.

The rules behind the tokens are ui-kit's
[design principles](https://github.com/theYockaman/ui-kit/blob/main/docs/design-principles.md).

## Update it

In a ui-kit checkout, on the commit you want:

```sh
npm run build && npm pack -w @theyockaman/ui   # builds packages/ui/dist/tokens.css (and the package, for React apps)
cp packages/ui/dist/tokens.css <this app>/apps/web/vendor/ui-kit-tokens-<commit>.css
```

Then point the `@import` at the top of `src/styles.css` at the new file, delete the old one, and update this README.
