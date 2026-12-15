/**
 * Settings (`#/settings`, no sign-in needed): the colour theme (system, light or dark; applied
 * at once) and which API this browser talks to, both saved in localStorage. The address is
 * needed by the mobile apps, whose page is not served by the API. Save checks that the API
 * answers; changing the address signs this browser out of the old one.
 */

import { Alert, Button, Card, Input, RadioGroup, Stack } from "@theyockaman/ui";
import { type FormEvent, useState } from "react";
import { DEFAULT_API_URL, saveConnection, savedConnection } from "../api/api.js";
import { AuthClient } from "../api/users-api.js";
import { useSession } from "../shell/session.js";
import { type Theme, savedTheme, setTheme } from "../shell/theme.js";
import { Page } from "../shell/ui.js";
import { message } from "../shell/useLoad.js";

export function SettingsPage() {
  return (
    <Page title="Settings" description="Saved in this browser only.">
      <ThemeCard />
      <ApiCard />
    </Page>
  );
}

/** Radio buttons for the theme: arrow keys move between them, and a choice applies at once. */
function ThemeCard() {
  const [theme, setShown] = useState<string>(savedTheme);
  const [saved, setSaved] = useState(true);
  return (
    <Card>
      <RadioGroup
        label="Theme"
        name="theme"
        orientation="horizontal"
        value={theme}
        onChange={(choice) => {
          setShown(choice);
          setSaved(setTheme(choice as Theme));
        }}
        options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}
        error={saved ? undefined : "This browser blocks saving settings, so the theme lasts until you reload."}
      />
    </Card>
  );
}

function ApiCard() {
  const { api } = useSession();
  const [url, setUrl] = useState(() => savedConnection().url);
  const [status, setStatus] = useState<{ tone: "info" | "success" | "danger"; text: string } | null>(null);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!saveConnection({ url })) {
      setStatus({ tone: "danger", text: "This browser blocks saving settings (private window?)." });
      return;
    }
    setStatus({ tone: "info", text: "Saved. Checking the API…" });
    try {
      const { users } = await new AuthClient(api).status();
      setStatus({ tone: "success", text: users ? "Connected." : "Connected. Nobody can sign in yet: make the first admin on the server." });
    } catch (error) {
      setStatus({ tone: "danger", text: `Saved, but the API did not answer: ${message(error)}` });
    }
  }

  return (
    <Card title="Connection" subtitle="Only the mobile apps need this. Changing it signs this browser out.">
      <form onSubmit={(event) => void save(event)}>
        <Stack gap={3}>
          <Input name="url" type="url" label="API address" placeholder={DEFAULT_API_URL || "This page's own address"} value={url} onChange={(e) => setUrl(e.target.value)} />
          <div><Button type="submit" variant="primary">Save and test</Button></div>
          {status ? <Alert variant={status.tone}>{status.text}</Alert> : null}
        </Stack>
      </form>
    </Card>
  );
}
