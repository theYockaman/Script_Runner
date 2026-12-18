/** Home (`#/`): what the API reports from `/health`. */

import { h } from "../shell/dom.js";
import type { View } from "./view.js";

export const homeView: View = {
  title: "Home",
  async render({ api }) {
    const health = await api.health();
    const row = (label: string, value: string): HTMLElement =>
      h("div", { class: "field" }, h("dt", {}, label), h("dd", {}, value));
    return h(
      "section",
      {},
      h("p", { class: health.ok ? "ok" : "error" }, health.ok ? "The API is healthy." : "The API reports a problem."),
      h(
        "dl",
        { class: "fields" },
        row("Environment", health.env),
        row("Database", health.database),
        row("Jobs", health.jobs.join(", ") || "none"),
      ),
    );
  },
};
