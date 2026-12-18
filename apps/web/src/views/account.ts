/**
 * Account (`#/account`): who you are, where notifications reach you besides the app (email,
 * push), changing your password (which signs out your other sessions), and your personal API
 * tokens for `script-runner-cli` and scripts. A new token is shown once, right after it is made.
 */

import { NotificationsClient } from "../api/notifications-api.js";
import { type ApiToken, AuthClient } from "../api/users-api.js";
import { h } from "../shell/dom.js";
import type { View } from "./view.js";

const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString() : "never");
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const accountView: View = {
  title: "Account",
  async render({ api, user, refresh }) {
    const auth = new AuthClient(api);
    const notifications = new NotificationsClient(api);
    const [tokens, prefs] = await Promise.all([auth.tokens(), notifications.preferences()]);

    const emailOn = h("input", { type: "checkbox", name: "email-on", checked: prefs.email });
    const emailAddress = h("input", { name: "email-address", type: "email", value: prefs.email_address ?? "", "aria-label": "Email address" });
    const pushOn = h("input", { type: "checkbox", name: "push-on", checked: prefs.push });
    const topic = h("input", { name: "ntfy-topic", value: prefs.ntfy_topic ?? "", maxlength: "64", "aria-label": "ntfy topic" });
    const prefsStatus = h("p", { role: "status" });
    const unavailable = (on: boolean, what: string): HTMLElement | null =>
      on ? null : h("p", { class: "muted" }, `${what} isn't set up on this server yet, so nothing will be sent.`);
    const prefsForm = h(
      "form",
      {
        class: "stack prefs",
        onsubmit: async (event: Event) => {
          event.preventDefault();
          try {
            await notifications.savePreferences({
              email: emailOn.checked,
              email_address: emailAddress.value,
              push: pushOn.checked,
              ntfy_topic: topic.value,
            });
            prefsStatus.className = "ok";
            prefsStatus.textContent = "Saved.";
          } catch (error) {
            prefsStatus.className = "error";
            prefsStatus.textContent = message(error);
          }
        },
      },
      h("p", { class: "muted" }, "You always see notifications here in the app. Also send them:"),
      h("label", { class: "checkbox" }, emailOn, "By email"),
      h("label", { class: "stack" }, "Email address", emailAddress),
      unavailable(prefs.available.email, "Email"),
      h("label", { class: "checkbox" }, pushOn, "By push (ntfy)"),
      h("label", { class: "stack" }, "ntfy topic (subscribe to it in the ntfy app; pick a long, hard-to-guess name)", topic),
      unavailable(prefs.available.push, "Push"),
      h("button", { type: "submit" }, "Save"),
      prefsStatus,
    );

    const current = h("input", { name: "current", type: "password", autocomplete: "current-password", required: true, "aria-label": "Current password" });
    const next = h("input", { name: "new", type: "password", autocomplete: "new-password", required: true, minlength: "12", "aria-label": "New password" });
    const again = h("input", { name: "again", type: "password", autocomplete: "new-password", required: true, "aria-label": "New password again" });
    const passwordStatus = h("p", { role: "status" });
    const passwordForm = h(
      "form",
      {
        class: "stack password",
        onsubmit: async (event: Event) => {
          event.preventDefault();
          if (next.value !== again.value) {
            passwordStatus.className = "error";
            passwordStatus.textContent = "The new passwords differ.";
            return;
          }
          try {
            await auth.changePassword(current.value, next.value);
            passwordStatus.className = "ok";
            passwordStatus.textContent = "Password changed. Your other sessions are signed out.";
            passwordForm.reset();
          } catch (error) {
            passwordStatus.className = "error";
            passwordStatus.textContent = message(error);
          }
        },
      },
      h("label", { class: "stack" }, "Current password", current),
      h("label", { class: "stack" }, "New password (12 characters or more)", next),
      h("label", { class: "stack" }, "New password again", again),
      h("button", { type: "submit" }, "Change password"),
      passwordStatus,
    );

    const name = h("input", { name: "token-name", required: true, maxlength: "64", placeholder: "laptop CLI", "aria-label": "Token name" });
    const created = h("div", { class: "stack", hidden: true });
    const tokenForm = h(
      "form",
      {
        class: "row",
        onsubmit: async (event: Event) => {
          event.preventDefault();
          try {
            const result = await auth.createToken(name.value);
            created.className = "stack notice";
            created.replaceChildren(
              h("strong", {}, `Your new token "${result.info.name}". Copy it now: it won't be shown again.`),
              h("code", { class: "secret" }, result.token),
              h("p", { class: "muted" }, "Use it as SCRIPT_RUNNER_TOKEN for script-runner-cli, or as an Authorization: Bearer header."),
            );
            created.hidden = false;
            name.value = "";
            list.replaceChildren(...rows(await auth.tokens()));
          } catch (error) {
            created.className = "error";
            created.replaceChildren(message(error));
            created.hidden = false;
          }
        },
      },
      name,
      h("button", { type: "submit" }, "Create token"),
    );

    const rows = (items: ApiToken[]): HTMLElement[] =>
      items.length
        ? items.map((token) =>
            h(
              "li",
              { class: "row" },
              h("span", {}, h("strong", {}, token.name), " ", h("code", {}, `${token.prefix}…`)),
              h("span", { class: "muted" }, token.revoked_at ? `revoked ${when(token.revoked_at)}` : `last used ${when(token.last_used_at)}`),
              token.revoked_at
                ? null
                : h("button", { class: "danger", onclick: async () => { await auth.revokeToken(token.id); refresh(); } }, "Revoke"),
            ),
          )
        : [h("li", { class: "muted" }, "No tokens yet.")];
    const list = h("ul", { class: "list tokens" }, ...rows(tokens));

    return h(
      "section",
      { class: "stack" },
      h("p", {}, "Signed in as ", h("strong", {}, user?.username ?? ""), ` (${user?.role ?? ""}).`),
      h("h2", {}, "Notifications"),
      prefsForm,
      h("h2", {}, "Password"),
      passwordForm,
      h("h2", {}, "API tokens"),
      h("p", { class: "muted" }, "For script-runner-cli and scripts. A token acts as you until you revoke it."),
      tokenForm,
      created,
      list,
    );
  },
};
