/**
 * Users (`#/users`, admins only): everyone, with buttons to change their role, deactivate or
 * reactivate them, and set a password; and a form to add someone. There is no public sign-up.
 */

import { type Role, type User, UsersClient } from "../api/users-api.js";
import { h } from "../shell/dom.js";
import type { View } from "./view.js";

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const usersView: View = {
  title: "Users",
  async render({ api, user: me, refresh }) {
    const users = new UsersClient(api);
    const everyone = await users.list();
    const alert = h("p", { class: "error", role: "alert", hidden: true });

    async function act(work: () => Promise<unknown>): Promise<void> {
      alert.hidden = true;
      try {
        await work();
        refresh();
      } catch (error) {
        alert.textContent = message(error);
        alert.hidden = false;
      }
    }

    const row = (person: User): HTMLElement => {
      const other: Role = person.role === "admin" ? "staff" : "admin";
      const you = person.id === me?.id ? " (you)" : "";
      return h(
        "li",
        { class: "row", "data-user": person.username },
        h("span", {}, h("strong", {}, person.username), you, " ", h("span", { class: "muted" }, person.role)),
        person.active ? null : h("span", { class: "error" }, "deactivated"),
        h("button", { class: "quiet", onclick: () => act(() => users.update(person.id, { role: other })) }, `Make ${other}`),
        h(
          "button",
          { class: person.active ? "danger" : "quiet", onclick: () => act(() => users.update(person.id, { active: !person.active })) },
          person.active ? "Deactivate" : "Reactivate",
        ),
      );
    };

    const username = h("input", { name: "username", required: true, "aria-label": "New username" });
    const password = h("input", { name: "password", type: "password", autocomplete: "new-password", required: true, minlength: "12", "aria-label": "New user's password" });
    const role = h("select", { name: "role", "aria-label": "Role" }, h("option", { value: "staff" }, "staff"), h("option", { value: "admin" }, "admin"));
    const addForm = h(
      "form",
      {
        class: "stack",
        onsubmit: (event: Event) => {
          event.preventDefault();
          void act(() => users.create(username.value, password.value, role.value as Role));
        },
      },
      h("label", { class: "stack" }, "Username", username),
      h("label", { class: "stack" }, "Password (12 characters or more)", password),
      h("label", { class: "stack" }, "Role", role),
      h("button", { type: "submit" }, "Add user"),
    );

    const who = h("select", { name: "who", "aria-label": "Whose password" }, ...everyone.map((p) => h("option", { value: String(p.id) }, p.username)));
    const newPassword = h("input", { name: "new-password", type: "password", autocomplete: "new-password", required: true, minlength: "12", "aria-label": "Their new password" });
    const resetForm = h(
      "form",
      {
        class: "stack",
        onsubmit: (event: Event) => {
          event.preventDefault();
          void act(() => users.setPassword(Number(who.value), newPassword.value));
        },
      },
      h("label", { class: "stack" }, "User", who),
      h("label", { class: "stack" }, "New password", newPassword),
      h("button", { type: "submit" }, "Set password"),
      h("p", { class: "muted" }, "Signs them out everywhere and lifts a lockout."),
    );

    return h(
      "section",
      { class: "stack" },
      alert,
      h("ul", { class: "list users" }, ...everyone.map(row)),
      h("h2", {}, "Add a user"),
      addForm,
      h("h2", {}, "Set a password"),
      resetForm,
    );
  },
};
