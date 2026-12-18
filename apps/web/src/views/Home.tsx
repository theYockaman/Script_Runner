/**
 * Home (`#/`): how the scripts are doing at a glance: how many there are, which ones failed or are running, and what
 * runs next. The API's own health is a line at the bottom, or an alert at the top when something is wrong.
 */

import { Alert, Button, Card, EmptyState, Link, Stat } from "@theyockaman/ui";
import { type ReactNode, useMemo } from "react";
import { type Script, ScriptsClient, failed, running } from "../api/scripts-api.js";
import { href } from "../shell/router.js";
import { useSession } from "../shell/session.js";
import { Ago, LoadError, Loading, Page, TwoLines } from "../shell/ui.js";
import { useLoad, usePolling } from "../shell/useLoad.js";
import { Outcome, scheduleWords } from "./Scripts.js";

/** How many rows each list shows; the rest are on Scripts. */
const ROWS = 5;

export function HomePage() {
  const { api } = useSession();
  const scripts = useMemo(() => new ScriptsClient(api), [api]);
  const health = useLoad(() => api.health(), [api]);
  const { data: all, error, reload, refresh } = useLoad(() => scripts.all(), [scripts]);
  usePolling(refresh, all ? (all.some((s) => running(s.last_run)) ? 2000 : 20_000) : null);

  return (
    <Page title="Home" actions={<Button variant="primary" leftIcon="terminal" onClick={() => (location.hash = href("scripts"))}>Open scripts</Button>}>
      {health.error ? <LoadError error={health.error} retry={health.reload} /> : null}
      {health.data && !health.data.ok ? <Alert variant="danger">The API reports a problem.</Alert> : null}
      {error ? <LoadError error={error} retry={reload} /> : null}
      {!all && !error ? <Loading /> : null}
      {all ? <Overview all={all} /> : null}
      {health.data ? (
        <p className="app-health">
          {health.data.ok ? <span>The API is healthy.</span> : null}
          <span>Environment: {health.data.env}</span>
          <span>Database: {health.data.database}</span>
          <span>Background jobs: {health.data.jobs.join(", ") || "none"}</span>
        </p>
      ) : null}
    </Page>
  );
}

function Overview({ all }: { all: Script[] }) {
  if (!all.length) {
    return <EmptyState bordered icon="terminal" title="No scripts yet" description="Scripts you add show up here, with what failed and what runs next." />;
  }
  const bad = all.filter((s) => failed(s.last_run)).sort((a, b) => b.last_run!.started_at.localeCompare(a.last_run!.started_at));
  const next = all.filter((s) => s.next_run).sort((a, b) => a.next_run!.localeCompare(b.next_run!));
  return (
    <>
      <div className="app-stats">
        <Stat label="Scripts" value={all.length} />
        <Stat label="Scheduled" value={next.length} />
        <Stat label="Running now" value={all.filter((s) => running(s.last_run)).length} />
        <Stat label="Last run failed" value={bad.length} />
      </div>
      <div className="app-columns">
        <Card title="Needs attention">
          <Rows
            scripts={bad}
            empty="Nothing failed on its last run."
            under={(s) => <Ago at={s.last_run!.started_at} />}
            side={(s) => <Outcome run={s.last_run!} />}
          />
        </Card>
        <Card title="Coming up">
          <Rows scripts={next} empty="Nothing is scheduled." under={(s) => scheduleWords(s.schedule!)} side={(s) => <Ago at={s.next_run!} />} />
        </Card>
      </div>
    </>
  );
}

/** The first few scripts of a list, each linked to its page. */
function Rows(props: { scripts: Script[]; empty: string; under(script: Script): ReactNode; side(script: Script): ReactNode }) {
  const { scripts, empty, under, side } = props;
  if (!scripts.length) return <span className="app-muted">{empty}</span>;
  return (
    <ul className="app-rows">
      {scripts.slice(0, ROWS).map((s) => (
        <li key={s.id}>
          <TwoLines top={<Link href={href("script", { id: String(s.id) })}>{s.name}</Link>} bottom={under(s)} />
          <span>{side(s)}</span>
        </li>
      ))}
      {scripts.length > ROWS ? <li><Link href={href("scripts")}>{`${scripts.length - ROWS} more in Scripts`}</Link></li> : null}
    </ul>
  );
}
