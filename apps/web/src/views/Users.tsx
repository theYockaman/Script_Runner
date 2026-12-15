/**
 * Users (`#/users`, admins only): everyone, with buttons to change their role, set a password, and deactivate or
 * reactivate them; and a dialog to add someone. There is no public sign-up.
 */

import { Alert, Badge, Button, DataTable, Input, Modal, Select, Stack } from "@theyockaman/ui";
import { type FormEvent, type ReactNode, useMemo, useState } from "react";
import { type Role, type User, UsersClient } from "../api/users-api.js";
import { useConfirm } from "../shell/confirm.js";
import { useSession } from "../shell/session.js";
import { toast } from "../shell/toast.js";
import { LoadError, Page, when } from "../shell/ui.js";
import { message, useLoad } from "../shell/useLoad.js";

export function UsersPage() {
  const { api, user: me } = useSession();
  const users = useMemo(() => new UsersClient(api), [api]);
  const list = useLoad(() => users.list(), [users]);
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<User | null>(null);

  async function act(work: () => Promise<unknown>, done: string): Promise<void> {
    try {
      await work();
      toast(done, { kind: "success" });
    } catch (error) {
      toast(message(error), { kind: "error" });
    }
    list.reload();
  }

  async function toggleActive(person: User): Promise<void> {
    if (person.active) {
      const sure = await confirm({ title: `Deactivate ${person.username}?`, description: "They are signed out everywhere and can't sign in until reactivated.", confirmLabel: "Deactivate", destructive: true });
      if (!sure) return;
    }
    await act(() => users.update(person.id, { active: !person.active }), person.active ? "Deactivated" : "Reactivated");
  }

  return (
    <Page title="Users" actions={<Button variant="primary" leftIcon="user-plus" onClick={() => setAdding(true)}>Add user</Button>}>
      {list.error ? <LoadError error={list.error} retry={list.reload} /> : null}
      <DataTable<User>
        data={list.data ?? []}
        rowKey={(u) => String(u.id)}
        emptyText={list.loading ? "Loading…" : "Nobody yet."}
        columns={[
          { key: "username", header: "User", sortable: true, render: (u) => <span><strong>{u.username}</strong>{u.id === me?.id ? " (you)" : ""}</span> },
          { key: "role", header: "Role", sortable: true, render: (u) => <Badge variant={u.role === "admin" ? "primary" : "neutral"}>{u.role}</Badge> },
          { key: "active", header: "Status", render: (u) => (u.active ? <Badge variant="success">active</Badge> : <Badge variant="danger">deactivated</Badge>) },
          { key: "created_at", header: "Added", sortable: true, render: (u) => when(u.created_at) },
          {
            key: "actions",
            header: "",
            align: "right",
            render: (u) => {
              const other: Role = u.role === "admin" ? "staff" : "admin";
              return (
                <Stack direction="row" gap={1} justify="flex-end" wrap>
                  <Button size="sm" variant="ghost" onClick={() => void act(() => users.update(u.id, { role: other }), `${u.username} is now ${other}`)}>Make {other}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setResetting(u)}>Set password</Button>
                  <Button size="sm" variant={u.active ? "danger" : "secondary"} onClick={() => void toggleActive(u)}>{u.active ? "Deactivate" : "Reactivate"}</Button>
                </Stack>
              );
            },
          },
        ]}
      />
      {adding ? (
        <AddUser
          onClose={() => setAdding(false)}
          onAdd={async (username, password, role) => {
            await users.create(username, password, role);
            toast("User added", { kind: "success" });
            setAdding(false);
            list.reload();
          }}
        />
      ) : null}
      {resetting ? (
        <SetPassword
          person={resetting}
          onClose={() => setResetting(null)}
          onSet={async (password) => {
            await users.setPassword(resetting.id, password);
            toast("Password set", { kind: "success" });
            setResetting(null);
          }}
        />
      ) : null}
    </Page>
  );
}

/** A form in a dialog: a thrown error from `onSubmit` shows above its buttons, and the dialog stays. */
function DialogForm(props: { title: string; description?: string; submitLabel: string; onSubmit(): Promise<void>; onClose(): void; children: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    await props.onSubmit().catch((failure: unknown) => setError(message(failure)));
  }
  return (
    <Modal open size="sm" title={props.title} description={props.description} onClose={props.onClose}>
      <form onSubmit={(event) => void submit(event)}>
        <Stack gap={3}>
          {props.children}
          {error ? <Alert variant="danger">{error}</Alert> : null}
          <Stack direction="row" gap={2} justify="flex-end">
            <Button type="button" onClick={props.onClose}>Cancel</Button>
            <Button type="submit" variant="primary">{props.submitLabel}</Button>
          </Stack>
        </Stack>
      </form>
    </Modal>
  );
}

function AddUser({ onAdd, onClose }: { onAdd(username: string, password: string, role: Role): Promise<void>; onClose(): void }) {
  const [form, setForm] = useState({ username: "", password: "", role: "staff" as Role });
  return (
    <DialogForm title="Add a user" submitLabel="Add" onClose={onClose} onSubmit={() => onAdd(form.username, form.password, form.role)}>
      <Input data-autofocus name="username" label="Username" required autoCapitalize="none" spellCheck={false} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
      <Input name="password" type="password" label="Password" hint="8 characters or more" autoComplete="new-password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
      <Select name="role" label="Role" hint="Staff can look; admins can also change and run scripts." value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} options={[{ value: "staff", label: "Staff" }, { value: "admin", label: "Admin" }]} />
    </DialogForm>
  );
}

function SetPassword({ person, onSet, onClose }: { person: User; onSet(password: string): Promise<void>; onClose(): void }) {
  const [password, setPassword] = useState("");
  return (
    <DialogForm title={`Set ${person.username}'s password`} description="Signs them out everywhere and lifts a lockout." submitLabel="Set password" onClose={onClose} onSubmit={() => onSet(password)}>
      <Input data-autofocus name="new-password" type="password" label="New password" hint="8 characters or more" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
    </DialogForm>
  );
}
