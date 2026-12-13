/**
 * Settings (`#/settings`, no sign-in needed): the colour theme (system, light or dark; applied
 * at once) and which API this browser talks to, both saved in localStorage. The address is
 * needed by the mobile apps, whose page is not served by the API. Save checks that the API
 * answers; changing the address signs this browser out of the old one.
 */

import { DEFAULT_API_URL, saveConnection, savedConnection } from "../api/api.js";
import { AuthClient } from "../api/users-api.js";
import { h } from "../shell/dom.js";
import { THEMES, type Theme, savedTheme, setTheme } from "../shell/theme.js";
import type { View } from "./view.js";

export const settingsView: View = {
  title: "Settings",
  render({ api }) {
    const saved = savedConnection();
    const url = h("input", {
      name: "url",
      type: "url",
      value: saved.url,
      placeholder: DEFAULT_API_URL || "This page's own address",
      "aria-label": "API address",
    });
    const status = h("p", { role: "status" });

    const form = h(
      "form",
      {
        class: "stack",
        onsubmit: async (event: Event) => {
          event.preventDefault();
          if (!saveConnection({ url: url.value })) {
            status.className = "error";
            status.textContent = "This browser blocks saving settings (private window?).";
            return;
          }
          status.className = "muted";
          status.textContent = "Saved. Checking the API…";
          try {
            const { users } = await new AuthClient(api).status();
            status.className = "ok";
            status.textContent = users ? "Connected." : "Connected. Nobody can sign in yet: make the first admin on the server.";
          } catch (error) {
            status.className = "error";
            status.textContent = `Saved, but the API did not answer: ${error instanceof Error ? error.message : String(error)}`;
          }
        },
      },
      h("label", { class: "stack" }, "API address", url),
      h("button", { type: "submit", class: "primary" }, "Save and test"),
      status,
    );
    return h("section", { class: "stack" }, themePicker(), form);
  },
};

const THEME_LABELS: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark" };

/** Radio buttons for the theme: arrow keys move between them, and a choice applies at once. */
function themePicker(): HTMLElement {
  const current = savedTheme();
  const status = h("p", { class: "error", role: "alert", hidden: true });
  const options = THEMES.map((theme) =>
    h(
      "label",
      { class: "checkbox" },
      h("input", {
        type: "radio",
        name: "theme",
        value: theme,
        checked: theme === current,
        onchange: () => {
          const saved = setTheme(theme);
          status.textContent = saved ? "" : "This browser blocks saving settings, so the theme lasts until you reload.";
          status.hidden = saved;
        },
      }),
      THEME_LABELS[theme],
    ),
  );
  return h("fieldset", { class: "theme" }, h("legend", {}, "Theme"), h("div", { class: "row" }, ...options), status);
}
