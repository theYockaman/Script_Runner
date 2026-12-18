/**
 * Entry point: the styles, the API client, and which view each route shows.
 * `VIEWS` is typed by `RouteName`, so adding a route in `shell/router.ts` without a
 * view here fails `npm run build`.
 */

import "./styles.css";
import { ScriptRunnerApi } from "./api/api.js";
import { createApp } from "./shell/app.js";
import { THEME_KEY, applyTheme, savedTheme } from "./shell/theme.js";
import { flushPending } from "./shell/undo.js";
import type { RouteName } from "./shell/router.js";
import { accountView } from "./views/account.js";
import { homeView } from "./views/home.js";
import { loginView } from "./views/login.js";
import { notFoundView } from "./views/not-found.js";
import { notificationsView } from "./views/notifications.js";
import { scriptView } from "./views/script.js";
import { scriptsView } from "./views/scripts.js";
import { settingsView } from "./views/settings.js";
import { usersView } from "./views/users.js";
import { auditView } from "./views/audit.js";
import type { View } from "./views/view.js";

const VIEWS: Record<RouteName, View> = {
  home: homeView,
  scripts: scriptsView,
  script: scriptView,
  notifications: notificationsView,
  users: usersView,
  audit: auditView,
  account: accountView,
  settings: settingsView,
  login: loginView,
};

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("index.html has no #app element");

// public/theme.js applied the saved theme before the first paint; follow changes made in other tabs.
window.addEventListener("storage", (event) => {
  if (event.key === THEME_KEY || event.key === null) applyTheme(savedTheme());
});
// A delete waiting for its Undo window is sent now if the page is closed or reloaded.
window.addEventListener("pagehide", () => void flushPending(true));

void createApp(root, { api: new ScriptRunnerApi(), views: VIEWS, notFound: notFoundView }).show();
