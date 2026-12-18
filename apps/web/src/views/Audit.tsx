/** The audit log (`#/audit`, admins): every recorded change, newest first, filtered and paged by the API. */

import { useMemo } from "react";
import { AuditClient } from "../api/audit-api.js";
import { useSession } from "../shell/session.js";
import { Page } from "../shell/ui.js";
import { HistoryTable } from "./History.js";

export function AuditPage() {
  const { api } = useSession();
  const audit = useMemo(() => new AuditClient(api), [api]);
  return (
    <Page title="Audit log" description="Who changed what, and when: scripts, users and API tokens. Passwords and tokens are never recorded.">
      <HistoryTable caption="Audit log" load={(query) => audit.page(query)} showRecord />
    </Page>
  );
}
