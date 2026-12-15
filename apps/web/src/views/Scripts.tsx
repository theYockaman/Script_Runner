/**
 * Scripts (`#/scripts`): every script in a table (what it runs, its schedule and its last run), kept current while
 * it is open. Admins can run one from its row and add one in a dialog; anyone signed in can look.
 */

import { Badge, Button, Code, Link, Modal } from "@theyockaman/ui";
import { type ReactNode, useMemo, useState } from "react";
import { type Language, type LastRun, type Script, type ScriptIn, ScriptsClient, languageLabel, outcome, running } from "../api/scripts-api.js";
import { useCommand } from "../shell/commands.js";
import { href } from "../shell/router.js";
import { inWords } from "../shell/schedule.js";
import { useSession } from "../shell/session.js";
import { ServerTable } from "../shell/table.js";
import { toast } from "../shell/toast.js";
import { Ago, LoadError, Loading, Page, TwoLines, when } from "../shell/ui.js";
import { isPending, usePendingVersion } from "../shell/undo.js";
import { message, useLoad } from "../shell/useLoad.js";
import { ScriptForm } from "./ScriptForm.js";

/** How often a list looks again by itself: while something runs, and otherwise (a schedule may start one). */
export const refreshEvery = (busy: boolean): number => (busy ? 1500 : 20_000);

/** What a script runs, short: the command, or "Inline (3 lines)". */
export function Source({ script }: { script: Script }) {
  if (!script.code) return <Code className="app-command" title={script.command}>{script.command}</Code>;
  const lines = script.code.trimEnd().split("\n").length;
  return <span title={script.code.slice(0, 300)}>{`Inline (${lines} line${lines === 1 ? "" : "s"})`}</span>;
}

/** A schedule in words ("Weekdays at 9:00 AM"), with its cron on hover; an unusual one as its cron. */
export function scheduleWords(cron: string): ReactNode {
  const words = inWords(cron);
  return words ? <span className="app-schedule" title={cron}>{words}</span> : <Code>{cron}</Code>;
}

/** How a run ended, as a badge: "OK", "Exit 3" or "Running". */
export function Outcome({ run }: { run: LastRun }) {
  const word = outcome(run);
  return <Badge dot variant={word === "OK" ? "success" : word === "Running" ? "info" : "danger"} title={when(run.started_at)}>{word}</Badge>;
}

function Name({ script, languages }: { script: Script; languages: Language[] }) {
  return (
    <TwoLines
      top={<Link href={href("script", { id: String(script.id) })}>{script.name}</Link>}
      bottom={<>{script.language ? `${languageLabel(languages, script.language)} · ` : ""}<Source script={script} /></>}
    />
  );
}

function Schedule({ script }: { script: Script }) {
  if (!script.schedule) return <span className="app-muted">Only when run</span>;
  return <TwoLines top={scheduleWords(script.schedule)} bottom={!script.enabled ? "Paused" : script.next_run ? <>Next <Ago at={script.next_run} /></> : null} />;
}

export function ScriptsPage() {
  const { api, user } = useSession();
  const scripts = useMemo(() => new ScriptsClient(api), [api]);
  const { data: languages, error, reload } = useLoad(() => scripts.languages(), [scripts]);
  const pending = usePendingVersion();
  const admin = user?.role === "admin";
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState(0); // counts openings: each starts a fresh form, as the kit keeps the old one while it closes
  const [starting, setStarting] = useState<number | null>(null);
  const [started, setStarted] = useState(0); // counts runs started here, to show them at once
  const startAdding = (): void => {
    setOpened((n) => n + 1);
    setAdding(true);
  };
  useCommand("New script", startAdding, "n", admin);

  async function add(input: ScriptIn): Promise<void> {
    const added = await scripts.add(input);
    toast("Script added", { kind: "success" });
    location.hash = href("script", { id: String(added.id) });
  }

  async function run(script: Script): Promise<void> {
    setStarting(script.id);
    try {
      await scripts.run(script.id);
      toast(`Started “${script.name}”`, { kind: "success" });
      setStarted((n) => n + 1);
    } catch (failure) {
      toast(message(failure), { kind: "error" });
    } finally {
      setStarting(null);
    }
  }

  const missing = (languages ?? []).filter((l) => !l.available).map((l) => l.label);
  return (
    <Page
      title="Scripts"
      description={missing.length ? `Not installed on the server: ${missing.join(", ")}.` : undefined}
      actions={admin ? <Button variant="primary" leftIcon="plus" onClick={startAdding}>New script</Button> : null}
    >
      {error ? <LoadError error={error} retry={reload} /> : null}
      {!languages && !error ? <Loading /> : null}
      {languages ? (
        <>
          <Modal open={admin && adding} onClose={() => setAdding(false)} title="New script" size="lg" closeOnBackdrop={false}>
            <ScriptForm key={opened} languages={languages} submitLabel="Add script" onSubmit={add} onCancel={() => setAdding(false)} />
          </Modal>
          <ServerTable<Script>
            caption="Scripts"
            columns={[
              { key: "name", label: "Name", sortable: true, cell: (s) => <Name script={s} languages={languages} /> },
              { key: "schedule", label: "Schedule", cell: (s) => <Schedule script={s} /> },
              { key: "last", label: "Last run", cell: (s) => (s.last_run ? <TwoLines top={<Outcome run={s.last_run} />} bottom={<Ago at={s.last_run.started_at} />} /> : <span className="app-muted">Never</span>) },
              ...(admin ? [{
                key: "run", label: "Actions", actions: true,
                cell: (s: Script) => <Button size="sm" leftIcon="play" aria-label={`Run ${s.name}`} loading={starting === s.id} disabled={running(s.last_run)} onClick={() => void run(s)}>Run</Button>,
              }] : []),
            ]}
            // Scripts waiting to be deleted (their Undo toast is showing) are left out, and out of the count.
            load={async (query) => {
              const page = await scripts.page(query);
              const items = page.items.filter((s) => !isPending(`script:${s.id}`));
              return { ...page, items, total: page.total - (page.items.length - items.length) };
            }}
            rowKey={(s) => s.id}
            sort="name"
            filterLabel="Filter scripts"
            empty={admin ? "No scripts yet. Add one with New script." : "No scripts yet. An admin can add them."}
            reloadKey={`${pending} ${started}`}
            refreshEvery={(rows) => refreshEvery(rows.some((s) => running(s.last_run)))}
          />
        </>
      ) : null}
    </Page>
  );
}
