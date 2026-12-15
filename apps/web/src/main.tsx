/** Entry point: the kit's styles, the app's own, and <App> on the API this page talks to. */

import "@theyockaman/ui/tokens.css"; // spacing, radius and type scales (style.css brings the colours)
import "@theyockaman/ui/style.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ScriptRunnerApi } from "./api/api.js";
import { App } from "./shell/App.js";
import { THEME_KEY, applyTheme, savedTheme } from "./shell/theme.js";
import { flushPending } from "./shell/undo.js";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("index.html has no #app element");

// public/theme.js applied the saved theme before the first paint; follow changes made in other tabs.
window.addEventListener("storage", (event) => {
  if (event.key === THEME_KEY || event.key === null) applyTheme(savedTheme());
});
// A delete waiting for its Undo window is sent now if the page is closed or reloaded.
window.addEventListener("pagehide", () => void flushPending(true));

createRoot(root).render(
  <StrictMode>
    <App api={new ScriptRunnerApi()} />
  </StrictMode>,
);
