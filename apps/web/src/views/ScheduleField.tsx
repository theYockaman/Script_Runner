/**
 * `ScheduleField`: when a script runs, picked as a choice and a time ("Weekdays", 9:00) or typed as cron. The value
 * is always cron, and one that isn't a common schedule is kept exactly as written.
 */

import { Input, Select, Stack } from "@theyockaman/ui";
import { useState } from "react";
import { DAYS, type ScheduleChoice, type ScheduleKind, choiceOf, cronOf, inWords } from "../shell/schedule.js";

const KINDS: { value: ScheduleKind; label: string }[] = [
  { value: "none", label: "Only when I run it" },
  { value: "hourly", label: "Every hour" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "Every week" },
  { value: "custom", label: "Custom (cron)" },
];

export function ScheduleField({ value, onChange }: { value: string; onChange(cron: string): void }) {
  const choice = choiceOf(value);
  const [custom, setCustom] = useState(choice.kind === "custom");
  const kind = custom ? "custom" : choice.kind;
  const set = (change: Partial<ScheduleChoice>): void => onChange(cronOf({ ...choice, ...change }));

  function pick(next: ScheduleKind): void {
    setCustom(next === "custom");
    if (next === "custom") return; // starts from the cron there is
    // Hourly keeps only minutes, so a time of day starts again at 9:00 after it.
    set({ kind: next, ...(next === "hourly" ? { time: "00:00" } : kind === "hourly" ? { time: "09:00" } : {}) });
  }

  return (
    <Stack gap={1}>
      <div className="app-form-row">
        <Select name="schedule" label="Schedule" value={kind} onChange={(e) => pick(e.target.value as ScheduleKind)} options={KINDS} />
        {kind === "weekly" ? (
          <Select label="Day" value={String(choice.day)} onChange={(e) => set({ day: Number(e.target.value) })} options={DAYS.map((day, i) => ({ value: String(i), label: day }))} />
        ) : null}
        {kind === "daily" || kind === "weekdays" || kind === "weekly" ? (
          <Input label="Time" type="time" required value={choice.time} onChange={(e) => e.target.value && set({ time: e.target.value })} />
        ) : null}
        {kind === "hourly" ? (
          <Input
            label="Minutes past the hour" type="number" min={0} max={59} required value={Number(choice.time.slice(3))}
            onChange={(e) => set({ time: `00:${Math.min(59, Math.max(0, Math.trunc(Number(e.target.value))))}` })}
          />
        ) : null}
        {kind === "custom" ? (
          <Input
            label="Cron" required spellCheck={false} autoCapitalize="none" className="app-mono" placeholder="*/15 * * * *" value={value} onChange={(e) => onChange(e.target.value)}
            hint={inWords(value) ?? "Minute, hour, day, month, weekday (0 is Sunday)"}
          />
        ) : null}
      </div>
      {kind === "none" ? null : <small className="app-muted">In the server's time zone.</small>}
    </Stack>
  );
}
