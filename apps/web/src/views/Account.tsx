/**
 * Account (`#/account`): who you are, where notifications reach you besides the app (email,
 * push), changing your password (which signs out your other sessions), and your personal API
 * tokens for `script-runner-cli` and scripts. A new token is shown once, right after it is made.
 */

import { Alert, Button, Card, Checkbox, DataTable, Input, Stack } from "@theyockaman/ui";
import { type FormEvent, useMemo, useState } from "react";
import { NotificationsClient, type PreferencesOut } from "../api/notifications-api.js";
import { type ApiToken, AuthClient } from "../api/users-api.js";
import { useConfirm } from "../shell/confirm.js";
import { useSession } from "../shell/session.js";
import { toast } from "../shell/toast.js";
import { LoadError, Loading, Page, when } from "../shell/ui.js";
import { message, useLoad } from "../shell/useLoad.js";

export function AccountPage() {
  const { user } = useSession();
  return (
    <Page title="Account" description={`Signed in as ${user?.username ?? ""} (${user?.role ?? ""}).`}>
      <NotificationsCard />
      <PasswordCard />
      <TokensCard />
    </Page>
  );
}

/** What a form's last save did, under its button. */
type Result = { ok: boolean; text: string } | null;
function Said({ result }: { result: Result }) {
  return result ? <Alert variant={result.ok ? "success" : "danger"}>{result.text}</Alert> : null;
}

function NotificationsCard() {
  const { api } = useSession();
  const client = useMemo(() => new NotificationsClient(api), [api]);
  const prefs = useLoad(() => client.preferences(), [client]);
  return (
    <Card title="Notifications" subtitle="You always see notifications here in the app. Also send them:">
      {prefs.error ? <LoadError error={prefs.error} retry={prefs.reload} /> : null}
      {prefs.data ? <PreferencesForm client={client} initial={prefs.data} /> : prefs.error ? null : <Loading />}
    </Card>
  );
}

function PreferencesForm({ client, initial }: { client: NotificationsClient; initial: PreferencesOut }) {
  const [form, setForm] = useState({ email: initial.email, email_address: initial.email_address ?? "", push: initial.push, ntfy_topic: initial.ntfy_topic ?? "" });
  const [result, setResult] = useState<Result>(null);
  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    try {
      await client.savePreferences(form);
      setResult({ ok: true, text: "Saved." });
    } catch (error) {
      setResult({ ok: false, text: message(error) });
    }
  }
  const unavailable = (what: string) => <span className="app-muted">{what} isn't set up on this server yet, so nothing will be sent.</span>;
  return (
    <form aria-label="Notifications" onSubmit={(event) => void save(event)}>
      <Stack gap={3}>
        <Checkbox name="email-on" label="By email" checked={form.email} onChange={(e) => setForm({ ...form, email: e.target.checked })} />
        <Input name="email-address" type="email" label="Email address" value={form.email_address} onChange={(e) => setForm({ ...form, email_address: e.target.value })} />
        {initial.available.email ? null : unavailable("Email")}
        <Checkbox name="push-on" label="By push (ntfy)" checked={form.push} onChange={(e) => setForm({ ...form, push: e.target.checked })} />
        <Input name="ntfy-topic" label="ntfy topic" hint="Subscribe to it in the ntfy app; pick a long, hard-to-guess name." maxLength={64} value={form.ntfy_topic} onChange={(e) => setForm({ ...form, ntfy_topic: e.target.value })} />
        {initial.available.push ? null : unavailable("Push")}
        <div><Button type="submit">Save</Button></div>
        <Said result={result} />
      </Stack>
    </form>
  );
}

function PasswordCard() {
  const { api } = useSession();
  const blank = { current: "", next: "", again: "" };
  const [form, setForm] = useState(blank);
  const [result, setResult] = useState<Result>(null);
  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (form.next !== form.again) return setResult({ ok: false, text: "The new passwords differ." });
    try {
      await new AuthClient(api).changePassword(form.current, form.next);
      setForm(blank);
      setResult({ ok: true, text: "Password changed. Your other sessions are signed out." });
    } catch (error) {
      setResult({ ok: false, text: message(error) });
    }
  }
  return (
    <Card title="Password">
      <form aria-label="Password" onSubmit={(event) => void save(event)}>
        <Stack gap={3}>
          <Input name="current" type="password" label="Current password" autoComplete="current-password" required value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
          <Input name="new" type="password" label="New password" hint="8 characters or more" autoComplete="new-password" required minLength={8} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
          <Input name="again" type="password" label="New password again" autoComplete="new-password" required value={form.again} onChange={(e) => setForm({ ...form, again: e.target.value })} />
          <div><Button type="submit">Change password</Button></div>
          <Said result={result} />
        </Stack>
      </form>
    </Card>
  );
}

function TokensCard() {
  const { api } = useSession();
  const auth = useMemo(() => new AuthClient(api), [api]);
  const tokens = useLoad(() => auth.tokens(), [auth]);
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);

  async function create(event: FormEvent): Promise<void> {
    event.preventDefault();
    try {
      const result = await auth.createToken(name);
      setCreated({ name: result.info.name, token: result.token });
      setName("");
      tokens.reload();
    } catch (error) {
      toast(message(error), { kind: "error" });
    }
  }

  async function revoke(token: ApiToken): Promise<void> {
    const sure = await confirm({ title: `Revoke “${token.name}”?`, description: "Anything using it stops working at once. This can't be undone.", confirmLabel: "Revoke", destructive: true });
    if (!sure) return;
    try {
      await auth.revokeToken(token.id);
    } catch (error) {
      toast(message(error), { kind: "error" });
    }
    tokens.reload();
  }

  return (
    <Card title="API tokens" subtitle="For script-runner-cli and scripts. A token acts as you until you revoke it.">
      <Stack gap={3}>
        <form onSubmit={(event) => void create(event)}>
          <Stack direction="row" gap={2} align="flex-end" wrap>
            <Input name="token-name" label="Token name" placeholder="laptop CLI" required maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit">Create token</Button>
          </Stack>
        </form>
        {created ? (
          <Alert variant="success" title={`Your new token “${created.name}”. Copy it now: it won't be shown again.`} onClose={() => setCreated(null)}>
            <Stack gap={1}>
              <code className="app-secret">{created.token}</code>
              <span>Use it as SCRIPT_RUNNER_TOKEN for script-runner-cli, or as an Authorization: Bearer header.</span>
            </Stack>
          </Alert>
        ) : null}
        {tokens.error ? <LoadError error={tokens.error} retry={tokens.reload} /> : null}
        <DataTable<ApiToken>
          dense
          data={tokens.data ?? []}
          rowKey={(t) => String(t.id)}
          emptyText={tokens.loading ? "Loading…" : "No tokens yet."}
          columns={[
            { key: "name", header: "Name", render: (t) => <span><strong>{t.name}</strong> <code>{t.prefix}…</code></span> },
            { key: "last_used_at", header: "Last used", render: (t) => (t.revoked_at ? `revoked ${when(t.revoked_at)}` : when(t.last_used_at)) },
            { key: "actions", header: "", align: "right", render: (t) => (t.revoked_at ? null : <Button size="sm" variant="danger" onClick={() => void revoke(t)}>Revoke</Button>) },
          ]}
        />
      </Stack>
    </Card>
  );
}
