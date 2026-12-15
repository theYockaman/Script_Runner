/**
 * Notifications (`#/notifications`): yours, newest first, unread ones marked. Opening one marks it read and goes to
 * its page; "Mark all read" clears the count. Each shows how its email and push deliveries went.
 */

import { Badge, Button, Card, EmptyState, Link, Stack } from "@theyockaman/ui";
import { useMemo } from "react";
import { type Delivery, type Notification, NotificationsClient } from "../api/notifications-api.js";
import { useSession } from "../shell/session.js";
import { toast } from "../shell/toast.js";
import { LoadError, Loading, Page, when } from "../shell/ui.js";
import { message, useLoad } from "../shell/useLoad.js";

const status = (d: Delivery): string =>
  `${d.channel}: ${d.status}${d.status === "failed" || d.status === "skipped" ? ` (${d.last_error ?? "no reason"})` : ""}`;
const tone = (d: Delivery) => (d.status === "sent" ? "success" : d.status === "failed" ? "danger" : "neutral");

export function NotificationsPage() {
  const { api, refreshUnread } = useSession();
  const client = useMemo(() => new NotificationsClient(api), [api]);
  const list = useLoad(() => client.list(), [client]);

  async function mark(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (error) {
      toast(message(error), { kind: "error" });
    }
    list.reload();
    refreshUnread();
  }
  async function open(n: Notification): Promise<void> {
    if (!n.read_at) await client.markRead(n.id).catch(() => undefined); // it still opens
    refreshUnread();
    location.hash = n.link ?? "";
  }

  const unread = (list.data ?? []).some((n) => !n.read_at);
  return (
    <Page title="Notifications" actions={unread ? <Button onClick={() => void mark(() => client.markAllRead())}>Mark all read</Button> : null}>
      {list.error ? <LoadError error={list.error} retry={list.reload} /> : null}
      {!list.data && !list.error ? <Loading /> : null}
      {list.data?.length === 0 ? <EmptyState icon="bell" title="Nothing yet" description="You're told here when a script starts failing." bordered /> : null}
      {list.data?.length ? (
        <ul className="app-list">
          {list.data.map((n) => (
            <li key={n.id} className={n.read_at ? "notification" : "notification unread"}>
              <Card
                title={n.title}
                subtitle={when(n.created_at)}
                actions={
                  <Stack direction="row" gap={2} align="center">
                    {n.read_at ? null : <Button size="sm" variant="ghost" onClick={() => void mark(() => client.markRead(n.id))}>Mark read</Button>}
                    {n.link ? <Link href={n.link} onClick={(event) => { event.preventDefault(); void open(n); }}>Open</Link> : null}
                  </Stack>
                }
              >
                {n.body || n.deliveries.length ? (
                  <Stack gap={2}>
                    {n.body ? <span>{n.body}</span> : null}
                    {n.deliveries.length ? (
                      <Stack direction="row" gap={2} wrap>
                        {n.deliveries.map((d) => <Badge key={d.channel} variant={tone(d)}>{status(d)}</Badge>)}
                      </Stack>
                    ) : null}
                  </Stack>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      ) : null}
    </Page>
  );
}
