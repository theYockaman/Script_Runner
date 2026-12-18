/**
 * The colour theme: follow the system, or force light or dark. The choice is saved per
 * browser and applied as `data-theme` on `<html>`, which the ui-kit tokens (vendor/) obey;
 * "system" removes it, so `prefers-color-scheme` decides.
 *
 * `public/theme.js` applies the saved choice before the page is first painted (no flash of
 * the wrong theme). It can't import this module, so it repeats THEME_KEY and the values;
 * tests/theme.test.ts runs it to keep the two in step.
 */

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_KEY = "script_runner.theme";

function isTheme(value: unknown): value is Theme {
  return THEMES.includes(value as Theme);
}

/** The saved choice; "system" when none is saved, it is unknown, or storage is blocked. */
export function savedTheme(): Theme {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return isTheme(value) ? value : "system";
  } catch {
    return "system";
  }
}

/** Show `theme` now: `data-theme` on `<html>` for light or dark, none for system. */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}

/** Save and show `theme`. Returns false when the browser blocks storage (it still shows, until a reload). */
export function setTheme(theme: Theme): boolean {
  applyTheme(theme);
  try {
    if (theme === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
    return true;
  } catch {
    return false;
  }
}
