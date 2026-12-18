/**
 * Sign in (`#/login`): username and password. Says how to make the first admin when nobody
 * can sign in yet, and points the mobile apps at Settings for the API address.
 */

import { AuthClient } from "../api/users-api.js";
import { h } from "../shell/dom.js";
import { href } from "../shell/router.js";
import type { View } from "./view.js";

export const loginView: View = {
  title: "Sign in",
  async render({ api, navigate, setUser }) {
    const auth = new AuthClient(api);
    const status = await auth.status().catch(() => null);
    const username = h("input", { name: "username", autocomplete: "username", required: true, "aria-label": "Username" });
    const password = h("input", {
      name: "password",
      type: "password",
      autocomplete: "current-password",
      required: true,
      "aria-label": "Password",
    });
    const alert = h("p", { class: "error", role: "alert", hidden: true });
    const button = h("button", { type: "submit" }, "Sign in");

    const form = h(
      "form",
      {
        class: "stack",
        onsubmit: async (event: Event) => {
          event.preventDefault();
          alert.hidden = true;
          button.disabled = true;
          try {
            setUser(await auth.login(username.value, password.value));
            navigate("home");
          } catch (error) {
            password.value = "";
            alert.textContent = error instanceof Error ? error.message : String(error);
            alert.hidden = false;
          } finally {
            button.disabled = false;
          }
        },
      },
      h("label", { class: "stack" }, "Username", username),
      h("label", { class: "stack" }, "Password", password),
      button,
      alert,
    );

    const notes: HTMLElement[] = [];
    if (status === null) {
      notes.push(h("p", { class: "error" }, "The API did not answer. Check its address in ", h("a", { href: href("settings") }, "Settings"), "."));
    } else if (!status.users) {
      notes.push(
        h("p", { class: "muted" }, "Nobody can sign in yet. On the server, make the first admin with ",
          h("code", {}, "script_runner users create-admin <username>"), "."),
      );
    }
    notes.push(h("p", { class: "muted" }, "Using the mobile app? Set the API address in ", h("a", { href: href("settings") }, "Settings"), "."));
    return h("section", { class: "stack" }, ...notes, form);
  },
};
