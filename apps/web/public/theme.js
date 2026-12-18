// Applies the saved colour theme before the first paint, so the page never flashes the wrong one.
// A copy of applyTheme(savedTheme()) from src/shell/theme.ts, which can't be imported here: keep
// the key and values the same (tests/theme.test.ts runs this file to check).
(function () {
  try {
    var theme = localStorage.getItem("script_runner.theme");
    if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);
  } catch (error) {
    // Storage blocked (some private windows): follow the system.
  }
})();
