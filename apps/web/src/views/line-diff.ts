/** The lines that differ between two texts: what the history shows for a script's code. */

export interface DiffLine {
  kind: "same" | "added" | "removed" | "gap";
  text: string;
}

export interface LineDiff {
  added: number;
  removed: number;
  /** The changed lines with a few unchanged ones around them; a "gap" line says how many were left out. */
  lines: DiffLine[];
}

const AROUND = 3;
const MOST_CELLS = 1_000_000; // above this (two versions that differ over ~1,000 lines each), show the old part, then the new

const linesOf = (text: string): string[] => (text ? text.replace(/\n$/, "").split("\n") : []);
const as = (kind: DiffLine["kind"]) => (text: string): DiffLine => ({ kind, text });

/** The middle part, where the first and the last lines differ: the longest common run of lines stays. */
function middle(before: string[], after: string[]): DiffLine[] {
  const rows = before.length;
  const width = after.length + 1;
  if (!rows || width === 1 || rows * width > MOST_CELLS) return [...before.map(as("removed")), ...after.map(as("added"))];
  const common = new Uint32Array((rows + 1) * width); // [i][j]: common lines from i in `before` and j in `after` on
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = width - 2; j >= 0; j--) {
      common[i * width + j] = before[i] === after[j] ? common[(i + 1) * width + j + 1]! + 1 : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < width - 1) {
    if (before[i] === after[j]) {
      lines.push(as("same")(before[i]!));
      i++;
      j++;
    } else if (common[(i + 1) * width + j]! >= common[i * width + j + 1]!) lines.push(as("removed")(before[i++]!));
    else lines.push(as("added")(after[j++]!));
  }
  return [...lines, ...before.slice(i).map(as("removed")), ...after.slice(j).map(as("added"))];
}

export function lineDiff(before: string, after: string): LineDiff {
  const old = linesOf(before);
  const next = linesOf(after);
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  let end = 0;
  while (end < old.length - start && end < next.length - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
  const all = [...old.slice(0, start).map(as("same")), ...middle(old.slice(start, old.length - end), next.slice(start, next.length - end)), ...old.slice(old.length - end).map(as("same"))];

  const keep = new Set<number>();
  all.forEach((line, at) => {
    if (line.kind !== "same") for (let near = at - AROUND; near <= at + AROUND; near++) keep.add(near);
  });
  const lines: DiffLine[] = [];
  let skipped = 0;
  const gap = (): void => {
    if (skipped) lines.push(as("gap")(`${skipped} unchanged line${skipped === 1 ? "" : "s"}`));
    skipped = 0;
  };
  all.forEach((line, at) => {
    if (!keep.has(at)) return void skipped++;
    gap();
    lines.push(line);
  });
  gap();
  return { added: all.filter((l) => l.kind === "added").length, removed: all.filter((l) => l.kind === "removed").length, lines };
}
