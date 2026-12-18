/** `NotificationsClient` for the notifications feature (`/api/notifications`): your list, unread count and channels. */

import type { ScriptRunnerApi } from "./api.js";

export interface Delivery {
  channel: "email" | "push";
  status: "pending" | "sent" | "failed" | "skipped";
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
}

export interface Notification {
  id: number;
  kind: string;
  title: string;
  body: string;
  /** A hash route in this app, such as `#/scripts/3`. */
  link: string | null;
  created_at: string;
  read_at: string | null;
  deliveries: Delivery[];
}

export interface Preferences {
  email: boolean;
  email_address: string | null;
  push: boolean;
  ntfy_topic: string | null;
}

export interface PreferencesOut extends Preferences {
  /** Which channels the server has set up. */
  available: { email: boolean; push: boolean };
}

export class NotificationsClient {
  constructor(private readonly api: ScriptRunnerApi) {}

  list(limit = 50): Promise<Notification[]> {
    return this.api.request<Notification[]>(`/api/notifications?limit=${limit}`);
  }

  async unread(): Promise<number> {
    return (await this.api.request<{ count: number }>("/api/notifications/unread")).count;
  }

  markRead(id: number): Promise<void> {
    return this.api.request<void>(`/api/notifications/${id}/read`, { method: "POST" });
  }

  async markAllRead(): Promise<number> {
    return (await this.api.request<{ count: number }>("/api/notifications/read-all", { method: "POST" })).count;
  }

  preferences(): Promise<PreferencesOut> {
    return this.api.request<PreferencesOut>("/api/notifications/preferences");
  }

  savePreferences(preferences: Preferences): Promise<PreferencesOut> {
    return this.api.request<PreferencesOut>("/api/notifications/preferences", { method: "PUT", body: preferences });
  }
}
