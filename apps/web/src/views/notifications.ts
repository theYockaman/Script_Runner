/**
 * Notifications (`#/notifications`): yours, newest first, unread ones in bold. Opening one
 * marks it read and goes to its page; "Mark all read" clears the count. Each shows how its
 * email and push deliveries went.
 */

import { type Delivery, NotificationsClient } from "../api/notifications-api.js";
import { h } from "../shell/dom.js";
import type { View } from "./view.js";

const status = (d: Delivery): string =>
  `${d.channel}: ${d.status}${d.status === "failed" || d.status === "skipped" ? ` (${d.last_error ?? "no reason"})` : ""}`;

export const notificationsView: View = {
  title: "Notifications",
  async render({ api, refresh }) {
    const notifications = new NotificationsClient(api);
    const list = await notifications.list();
    if (!list.length) return h("p", { class: "muted" }, "Nothing yet.");

    const unread = list.some((n) => !n.read_at);
    const items = list.map((n) =>
      h(
        "li",
        { class: `notification${n.read_at ? "" : " unread"}`, "data-id": String(n.id) },
        h("p", { class: "title" }, n.title),
        n.body ? h("p", {}, n.body) : null,
        h("p", { class: "muted" }, new Date(n.created_at).toLocaleString(), ...n.deliveries.map((d) => ` · ${status(d)}`)),
        h(
          "div",
          { class: "row" },
          n.link
            ? h(
                "a",
                {
                  href: n.link,
                  onclick: async (event: Event) => {
                    event.preventDefault();
                    if (!n.read_at) await notifications.markRead(n.id);
                    location.hash = n.link ?? "";
                  },
                },
                "Open",
              )
            : null,
          n.read_at
            ? null
            : h("button", { class: "quiet", onclick: async () => { await notifications.markRead(n.id); refresh(); } }, "Mark read"),
        ),
      ),
    );
    return h(
      "section",
      { class: "stack" },
      unread
        ? h("button", { class: "quiet", onclick: async () => { await notifications.markAllRead(); refresh(); } }, "Mark all read")
        : null,
      h("ul", { class: "list notifications" }, ...items),
    );
  },
};
