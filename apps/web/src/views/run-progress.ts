/**
 * How far along a run is, when its script says so. A script prints a line like one of these, and prints it again as
 * it goes; the last one counts:
 *
 *   [progress] 3/10 Copying files
 *   [progress] 45%
 */

const LINE = /^\[progress\][ \t]+(\d+(?:\.\d+)?)[ \t]*(?:%|\/[ \t]*(\d+(?:\.\d+)?))(?:[ \t]+(.*))?$/;

export interface Progress {
  value: number;
  max: number;
  /** What it is doing, or "". */
  text: string;
}

/** The last progress line in what a script printed, or null when there is none. */
export function progressOf(stdout: string): Progress | null {
  for (const line of stdout.split("\n").reverse()) {
    const found = LINE.exec(line.trimEnd());
    const max = Number(found?.[2] ?? 100);
    if (found && max > 0) return { value: Math.min(Number(found[1]), max), max, text: found[3] ?? "" };
  }
  return null;
}

/** How far along, in a few characters: "10/14" or "45%" (`words`: "10 of 14"). */
export function stepsOf(progress: Progress, words = false): string {
  if (progress.max === 100) return `${Math.round(progress.value)}%`;
  return `${Math.floor(progress.value)}${words ? " of " : "/"}${progress.max}`;
}

/** What a script printed, without its progress lines. */
export const withoutProgress = (stdout: string): string => stdout.split("\n").filter((line) => !LINE.test(line.trimEnd())).join("\n");

/** Seconds in words, such as "under 1 s", "3 s" or "2 min 5 s". */
export function seconds(count: number): string {
  if (count < 1) return "under 1 s";
  return count < 60 ? `${count} s` : `${Math.floor(count / 60)} min ${count % 60} s`;
}
