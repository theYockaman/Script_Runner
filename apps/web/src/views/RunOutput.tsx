/**
 * A run on the script's page: `RunResult` (a badge, with a progress bar and its step, such as 10/14, while it runs),
 * `RunTime` (which counts up while it runs) and `RunOutput`, what it has printed so far with its progress, or all of it
 * once it has ended. `RunOutput fill` takes the height its parent gives it, for the output beside the runs table.
 */

import { ProgressBar, Stack } from "@theyockaman/ui";
import { useEffect, useRef, useState } from "react";
import { type Run, running } from "../api/scripts-api.js";
import { CodeArea } from "../shell/ui.js";
import { Outcome } from "./Scripts.js";
import { progressOf, seconds, stepsOf, withoutProgress } from "./run-progress.js";

export function RunResult({ run }: { run: Run }) {
  if (!running(run)) return <Outcome run={run} />;
  const progress = progressOf(run.stdout);
  return (
    <div className="app-running">
      <span className="app-running-top">
        <Outcome run={run} />
        {progress ? <small className="app-muted">{stepsOf(progress)}</small> : null}
      </span>
      <ProgressBar size="sm" value={progress?.value} max={progress?.max} aria-label="Progress" />
    </div>
  );
}

/** How long a run took, or has taken so far. */
export function RunTime({ run }: { run: Run }) {
  const [now, setNow] = useState(Date.now);
  const live = running(run);
  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const end = run.finished_at ? Date.parse(run.finished_at) : now;
  return seconds(Math.max(0, Math.round((end - Date.parse(run.started_at)) / 1000)));
}

/** One stream of output. While it grows it stays at its end, unless someone has scrolled up to read. */
function Stream({ label, text, live }: { label: string; text: string; live: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const pre = box.current?.querySelector("pre");
    if (!live || !pre) return undefined;
    const scrolled = (): void => void (follow.current = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24);
    pre.addEventListener("scroll", scrolled);
    return () => pre.removeEventListener("scroll", scrolled);
  }, [live]);
  useEffect(() => {
    const pre = box.current?.querySelector("pre");
    if (live && pre && follow.current) pre.scrollTop = pre.scrollHeight;
  }, [live, text]);
  return (
    <Stack gap={1} className="app-stream">
      <strong>{label}</strong>
      <div ref={box} className={live ? "app-stream-box app-live" : "app-stream-box"}><CodeArea plain code={text} /></div>
    </Stack>
  );
}

export function RunOutput({ run, fill = false }: { run: Run; fill?: boolean }) {
  const live = running(run);
  const progress = live ? progressOf(run.stdout) : null;
  const stdout = withoutProgress(run.stdout);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (live && !fill) top.current?.scrollIntoView({ block: "nearest" }); // opened while it runs: bring the newest line on screen
  }, []);
  return (
    <div ref={top} className={fill ? "app-run-output" : undefined}>
      <Stack gap={3}>
        {live ? (
          <ProgressBar
            value={progress?.value}
            max={progress?.max}
            label={progress?.text || "Running"}
            showValue={progress ? (value, max) => stepsOf({ value, max, text: "" }, true) : undefined}
          />
        ) : null}
        {live || stdout.trim() ? <Stream label="Standard output" text={stdout.trim() ? stdout : "Nothing printed yet."} live={live} /> : null}
        {run.stderr ? <Stream label="Standard error" text={run.stderr} live={live} /> : null}
        {live || stdout.trim() || run.stderr ? null : <span className="app-muted">It printed nothing.</span>}
        {live && !progress ? <small className="app-muted">To show how far along it is, have the script print lines like <code>[progress] 3/10 Copying files</code>.</small> : null}
      </Stack>
    </div>
  );
}
