/**
 * One script (`#/scripts/:id`): what it runs and when, then a tab each for its runs with their output, its code, its
 * variables and its history (who added and changed it, from the audit log). A run started here opens its own output, and the page
 * follows it until it ends. Admins also get Run now, Edit (a dialog) and Delete; Delete asks first, goes back to the
 * list at once, and is sent a few seconds later unless undone.
 */

import { Badge, Button, Card, DescriptionList, Modal, Stack, type TabItem, Tabs } from "@theyockaman/ui";
import { useEffect, useMemo, useState } from "react";
import { type Run, type Script, type ScriptIn, ScriptsClient, languageLabel, running } from "../api/scripts-api.js";
import { useCommand } from "../shell/commands.js";
import { useConfirm } from "../shell/confirm.js";
import { href } from "../shell/router.js";
import { useSession } from "../shell/session.js";
import { ServerTable } from "../shell/table.js";
import { toast } from "../shell/toast.js";
import { Ago, CodeArea, LoadError, Loading, Page, TwoLines, when } from "../shell/ui.js";
import { later } from "../shell/undo.js";
import { message, useLoad, usePolling } from "../shell/useLoad.js";
import { HistoryTable } from "./History.js";
import { ScriptForm } from "./ScriptForm.js";
import { downloadText, fileNameOf } from "./script-file.js";
import { Outcome, Source, refreshEvery, scheduleWords } from "./Scripts.js";
import { VariablesTab, unsaved } from "./Variables.js";
import { type Variable, variablesSummary } from "./env-text.js";

/** How long a run took, such as "3 s" or "2 min 5 s"; "" while it runs. */
export function duration(run: Run): string {
  if (!run.finished_at) return "";
  const seconds = Math.max(0, Math.round((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000));
  if (seconds < 1) return "under 1 s";
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

const TRIGGERS: Record<string, string> = { manual: "Run by hand", schedule: "On schedule", imported: "Imported" };

/** A run's output: what it wrote to stdout and stderr, each in its own block. */
function Output({ run }: { run: Run }) {
  if (running(run)) return <span className="app-muted">Its output shows here when it finishes.</span>;
  if (!run.stdout && !run.stderr) return <span className="app-muted">It printed nothing.</span>;
  const block = (label: string, text: string) => (text ? (
    <Stack gap={1}>
      <strong>{label}</strong>
      <CodeArea plain code={text} />
    </Stack>
  ) : null);
  return (
    <Stack gap={3}>
      {block("Standard output", run.stdout)}
      {block("Standard error", run.stderr)}
    </Stack>
  );
}

export function ScriptPage({ id }: { id: string }) {
  const { api } = useSession();
  const scripts = useMemo(() => new ScriptsClient(api), [api]);
  const page = useLoad(() => Promise.all([scripts.get(id), scripts.languages()]), [scripts, id]);
  const back = { href: href("scripts"), label: "All scripts" };
  if (!page.data) {
    return <Page title="Script" back={back}>{page.error ? <LoadError error={page.error} retry={page.reload} /> : <Loading />}</Page>;
  }
  const [script, languages] = page.data;
  return <Loaded scripts={scripts} script={script} languages={languages} reload={page.reload} refresh={page.refresh} back={back} />;
}

function Loaded(props: { scripts: ScriptsClient; script: Script; languages: Awaited<ReturnType<ScriptsClient["languages"]>>; reload(): void; refresh(): void; back: { href: string; label: string } }) {
  const { scripts, script, languages, reload, refresh } = props;
  const { user } = useSession();
  const confirm = useConfirm();
  const admin = user?.role === "admin";
  const [editing, setEditing] = useState(false);
  const [opened, setOpened] = useState(0); // counts openings: each starts a fresh form, as the kit keeps the old one while it closes
  const [runs, setRuns] = useState(0); // counts up to load the runs again
  const [started, setStarted] = useState<number | null>(null); // the run started last, which opens by itself
  const [saves, setSaves] = useState(0); // counts up to load the history again
  const [tab, setTab] = useState("runs");
  const [draft, setDraft] = useState<Variable[] | null>(null); // variables being changed
  usePolling(refresh, 20_000); // its next run
  useEffect(() => setDraft((old) => (unsaved(script, old) ? old : null)), [script.env]); // saved: show what is stored

  async function runNow(): Promise<void> {
    if (unsaved(script, draft)) {
      setTab("variables");
      toast("Save or discard the variables first");
      return;
    }
    try {
      const { run_id } = await scripts.run(script.id);
      setStarted(run_id);
      setTab("runs");
    } catch (error) {
      toast(message(error), { kind: "error" });
    }
    setRuns((n) => n + 1);
  }
  const edit = (): void => {
    setOpened((n) => n + 1);
    setEditing(true);
  };
  useCommand("Run now", () => void runNow(), "r", admin);

  async function remove(): Promise<void> {
    const sure = await confirm({ title: "Delete this script?", description: `${script.name} and its run history`, confirmLabel: "Delete", destructive: true });
    if (!sure) return;
    later(`script:${script.id}`, (urgent) => scripts.delete(script.id, { keepalive: urgent }), { message: `Deleted “${script.name}”` });
    location.hash = href("scripts");
  }

  async function save(change: ScriptIn): Promise<void> {
    await scripts.update(script.id, change);
    toast("Saved", { kind: "success" });
    setEditing(false);
    setSaves((n) => n + 1);
    reload();
  }

  async function saveVariables(env: string): Promise<void> {
    await scripts.update(script.id, { env });
    toast("Saved", { kind: "success" });
    setSaves((n) => n + 1);
    refresh();
  }

  const fileName = fileNameOf(script, languages);
  const tabs: TabItem[] = [
    {
      id: "runs",
      label: "Runs",
      content: (
        <ServerTable<Run>
          caption="Runs"
          columns={[
            { key: "started_at", label: "Started", sortable: true, cell: (r) => <TwoLines top={<Ago at={r.started_at} />} bottom={when(r.started_at)} /> },
            { key: "outcome", label: "Result", cell: (r) => <Outcome run={r} /> },
            { key: "duration", label: "Took", cell: duration },
            { key: "trigger", label: "How", cell: (r) => TRIGGERS[r.trigger] ?? r.trigger },
          ]}
          load={(query) => scripts.runs(script.id, query)}
          rowKey={(r) => r.id}
          sort="-started_at"
          filterLabel="Filter runs"
          tools={<Button size="sm" leftIcon="refresh" onClick={() => setRuns((n) => n + 1)}>Refresh runs</Button>}
          empty="It hasn't run yet."
          reloadKey={runs}
          refreshEvery={(rows) => refreshEvery(rows.some(running))}
          openKey={started}
          expandLabel="Output"
          expand={(r) => <Output run={r} />}
        />
      ),
    },
    ...(script.code ? [{
      id: "code",
      label: "Code",
      content: (
        <Stack gap={2}>
          <div className="app-file-bar">
            <span className="app-muted">{fileName}</span>
            <Button size="sm" leftIcon="download" onClick={() => downloadText(fileName, script.code!)}>Download</Button>
          </div>
          <CodeArea code={script.code} language={script.language ?? "bash"} showLineNumbers />
        </Stack>
      ),
    }] : []),
    { id: "variables", label: "Variables", content: <VariablesTab script={script} admin={admin} draft={draft} onDraft={setDraft} onSave={saveVariables} /> },
    { id: "history", label: "History", content: <HistoryTable caption="History" load={(query) => scripts.history(script.id, query)} reloadKey={saves} /> },
  ];
  return (
    <Page
      title={script.name}
      back={props.back}
      badges={!script.schedule ? null : script.enabled ? <Badge variant="success">Scheduled</Badge> : <Badge variant="warning">Paused</Badge>}
      actions={admin ? (
        <>
          <Button variant="ghost" leftIcon="trash" onClick={() => void remove()}>Delete</Button>
          <Button leftIcon="pencil" onClick={edit}>Edit</Button>
          <Button variant="primary" leftIcon="play" onClick={() => void runNow()}>Run now</Button>
        </>
      ) : null}
    >
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit script" size="lg" closeOnBackdrop={false}>
        <ScriptForm key={opened} languages={languages} initial={script} submitLabel="Save" onSubmit={save} onCancel={() => setEditing(false)} />
      </Modal>
      <Card>
        <DescriptionList
          layout="columns"
          items={[
            { label: "Runs", value: <Source script={script} /> },
            { label: "Language", value: languageLabel(languages, script.language) },
            { label: "Schedule", value: script.schedule ? scheduleWords(script.schedule) : "Only when run" },
            { label: "Next run", value: script.next_run ? <Ago at={script.next_run} /> : "—" },
            { label: "Variables", value: variablesSummary(script.env) },
          ]}
        />
      </Card>
      <Tabs items={tabs} value={tabs.some((t) => t.id === tab) ? tab : "runs"} onChange={setTab} transition="none" />
    </Page>
  );
}
