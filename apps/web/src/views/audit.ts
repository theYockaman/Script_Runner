/** The audit log (`#/audit`, admins): every recorded change, newest first, filtered and paged by the API. */

import { AuditClient } from "../api/audit-api.js";
import { h } from "../shell/dom.js";
import type { View } from "./view.js";
import { historyTable } from "./history.js";

export const auditView: View = {
  title: "Audit log",
  async render({ api }) {
    const audit = new AuditClient(api);
    const table = historyTable({ caption: "Audit log", load: (query) => audit.page(query), showRecord: true });
    await table.ready;
    return h(
      "section",
      { class: "stack" },
      h("p", { class: "muted" }, "Who changed what, and when: scripts, users and API tokens. Passwords and tokens are never recorded."),
      table.element,
    );
  },
};
