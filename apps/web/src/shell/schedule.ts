/**
 * Cron schedules in plain words, and the common ones as choices for a form. Five fields (minute, hour, day, month,
 * weekday with 0 or 7 for Sunday) or an alias such as `@daily`. Anything unusual is left as cron, never guessed at.
 * The same file as Workbench's `src/app/schedule.ts`: a candidate for ui-kit.
 */

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const SHORT = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const ALIASES: Record<string, string> = { "@hourly": "0 * * * *", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@weekly": "0 0 * * 0", "@monthly": "0 0 1 * *" };

/** The schedules the form offers. `custom` is cron typed by hand; `none` runs only when asked. */
export type ScheduleKind = "none" | "hourly" | "daily" | "weekdays" | "weekly" | "custom";

export interface ScheduleChoice {
  kind: ScheduleKind;
  /** "HH:MM". Hourly uses only the minutes. */
  time: string;
  /** 0 is Sunday. Only for weekly. */
  day: number;
}

const two = (n: number) => String(n).padStart(2, "0");

/** A whole number from `min` to `max`, or null. */
function number(text: string | undefined, min: number, max: number): number | null {
  if (!text || !/^\d{1,2}$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

/** A weekday field as days of the week, or null when it isn't a plain list of days or ranges. */
function weekdays(field: string): number[] | null {
  const day = (text: string) => (SHORT.includes(text) ? SHORT.indexOf(text) : number(text, 0, 7));
  const days = new Set<number>();
  for (const part of field.toLowerCase().split(",")) {
    const ends = part.split("-").map(day);
    const [from, to = from] = ends;
    if (ends.length > 2 || from === null || from === undefined || to === null || to === undefined || to < from) return null;
    for (let d = from; d <= to; d++) days.add(d % 7);
  }
  return [...days].sort((a, b) => a - b);
}

function fieldsOf(cron: string): string[] {
  const text = cron.trim();
  return (ALIASES[text.toLowerCase()] ?? text).split(/\s+/);
}

/** The form's choice for a schedule; `custom` when none of the others says exactly the same thing. */
export function choiceOf(cron: string): ScheduleChoice {
  const choice = { time: "09:00", day: 1 };
  if (!cron.trim()) return { kind: "none", ...choice };
  const [m, h, dom, month, dow, ...rest] = fieldsOf(cron);
  const minute = number(m, 0, 59);
  const hour = number(h, 0, 23);
  if (rest.length || minute === null || dom !== "*" || month !== "*" || dow === undefined) return { kind: "custom", ...choice };
  if (h === "*" && dow === "*") return { kind: "hourly", time: `00:${two(minute)}`, day: 1 };
  if (hour === null) return { kind: "custom", ...choice };
  const time = `${two(hour)}:${two(minute)}`;
  if (dow === "*") return { kind: "daily", time, day: 1 };
  const days = weekdays(dow);
  if (days?.join() === "1,2,3,4,5") return { kind: "weekdays", time, day: 1 };
  if (days?.length === 1) return { kind: "weekly", time, day: days[0]! };
  return { kind: "custom", time, day: 1 };
}

/** The cron for a choice; "" for none and for custom, which the form keeps as typed. */
export function cronOf({ kind, time, day }: ScheduleChoice): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  if (kind === "hourly") return `${minute} * * * *`;
  if (kind === "daily") return `${minute} ${hour} * * *`;
  if (kind === "weekdays") return `${minute} ${hour} * * 1-5`;
  if (kind === "weekly") return `${minute} ${hour} * * ${day}`;
  return "";
}

/** "2:00 AM", as this device writes times. */
function clock(time: string): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** A schedule in words ("Weekdays at 9:00 AM"), or null when only its cron says it exactly. */
export function inWords(cron: string): string | null {
  const choice = choiceOf(cron);
  const at = clock(choice.time);
  if (choice.kind === "hourly") return choice.time === "00:00" ? "Every hour" : `Every hour at :${choice.time.slice(3)}`;
  if (choice.kind === "daily") return `Every day at ${at}`;
  if (choice.kind === "weekdays") return `Weekdays at ${at}`;
  if (choice.kind === "weekly") return `${DAYS[choice.day]}s at ${at}`;
  const [m = "", h = "", dom = "", month = "", dow = "", ...rest] = fieldsOf(cron);
  if (rest.length || month !== "*") return null;
  const every = /^\*(?:\/(\d{1,2}))?$/.exec(m);
  if (every && h === "*" && dom === "*" && dow === "*") {
    const step = Number(every[1] ?? 1);
    if (step === 1) return "Every minute";
    return step > 1 && 60 % step === 0 ? `Every ${step} minutes` : null; // */7 is uneven at the top of the hour
  }
  const minute = number(m, 0, 59);
  const hour = number(h, 0, 23);
  if (minute === null || hour === null) return null;
  const when = clock(`${two(hour)}:${two(minute)}`);
  const date = number(dom, 1, 31);
  if (date !== null && dow === "*") return `Day ${date} of every month at ${when}`;
  const days = dom === "*" ? weekdays(dow) : null;
  return days && days.length < 7 ? `${days.map((d) => DAYS[d]!.slice(0, 3)).join(", ")} at ${when}` : null;
}
