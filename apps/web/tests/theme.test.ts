import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_KEY, THEMES, applyTheme, savedTheme, setTheme } from "../src/shell/theme.js";

const html = document.documentElement;
// Vitest runs from apps/web (npm scripts start there), so the files are read from that folder.
const bootScript = readFileSync(resolve(process.cwd(), "public/theme.js"), "utf8");
const indexHtml = readFileSync(resolve(process.cwd(), "index.html"), "utf8");

/** Run public/theme.js the way the page's <head> does. */
const boot = (): void => new Function(bootScript)();

beforeEach(() => {
  localStorage.clear();
  html.removeAttribute("data-theme");
});
afterEach(() => vi.unstubAllGlobals());

describe("theme", () => {
  it("is the system's until a choice is saved, and ignores unknown values", () => {
    expect(savedTheme()).toBe("system");
    localStorage.setItem(THEME_KEY, "purple");
    expect(savedTheme()).toBe("system");
    localStorage.setItem(THEME_KEY, "dark");
    expect(savedTheme()).toBe("dark");
  });

  it("forces light or dark with data-theme on <html>; system removes it", () => {
    setTheme("dark");
    expect(html.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    setTheme("light");
    expect(html.getAttribute("data-theme")).toBe("light");
    setTheme("system");
    expect(html.hasAttribute("data-theme")).toBe(false);
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it("still shows the theme when storage is blocked, and says it wasn't saved", () => {
    const blocked = (): never => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
    expect(setTheme("dark")).toBe(false);
    expect(html.getAttribute("data-theme")).toBe("dark");
    expect(savedTheme()).toBe("system");
    html.removeAttribute("data-theme");
    expect(boot).not.toThrow();
    expect(html.hasAttribute("data-theme")).toBe(false);
  });

  it("public/theme.js does exactly what applyTheme(savedTheme()) does, for every saved value", () => {
    expect(bootScript).toContain(`"${THEME_KEY}"`);
    for (const stored of [...THEMES, "purple", null]) {
      if (stored === null) localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, stored);
      html.removeAttribute("data-theme"); // a fresh page
      applyTheme(savedTheme());
      const expected = html.getAttribute("data-theme");
      html.removeAttribute("data-theme");
      boot();
      expect(html.getAttribute("data-theme"), `saved: ${stored}`).toBe(expected);
    }
  });

  it("index.html runs public/theme.js in <head>, before the styles and the app", () => {
    const head = indexHtml.slice(0, indexHtml.indexOf("</head>"));
    const boot = indexHtml.indexOf('<script src="/theme.js"></script>');
    expect(boot).toBeGreaterThan(0);
    expect(head).toContain('<script src="/theme.js"></script>');
    expect(boot).toBeLessThan(indexHtml.indexOf('type="module"'));
    expect(head).not.toMatch(/<script src="\/theme.js" (async|defer)/);
  });
});
