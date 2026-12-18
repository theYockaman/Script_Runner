/** History in a few words, and the lines of code that changed. */

import { describe, expect, it } from "vitest";
import type { AuditEntry } from "../src/api/audit-api.js";
import { showValue, summary } from "../src/views/History.js";
import { lineDiff } from "../src/views/line-diff.js";

const entry = (action: string, changes: AuditEntry["changes"]): AuditEntry => ({ id: 1, at: "", actor_id: 1, actor_name: "ada", via: "web", entity: "script", entity_id: "1", action, label: "", changes });
const shown = (before: string, after: string) => lineDiff(before, after).lines.map((l) => `${{ same: " ", added: "+", removed: "-", gap: "~" }[l.kind]}${l.text}`);
const many = Array.from({ length: 20 }, (_, i) => `line ${i}`);

describe("an entry in a line", () => {
  it.each([
    ["added", { name: { old: null, new: "x" }, code: { old: null, new: "a\nb" } }, "Added"],
    ["password_reset", {}, "Password reset"],
    ["changed", { code: { old: "a\nb\n", new: "a\nc\nd\n" } }, "Code +2 −1"],
    ["changed", { code: { old: "a", new: null }, command: { old: null, new: "a.sh" } }, "Code removed · Command: a.sh"],
    ["changed", { enabled: { old: false, new: true }, schedule: { old: null, new: "*/15 * * * *" } }, "Turned on · Schedule: Every 15 minutes"],
    ["changed", { env_changed: { old: null, new: ["TOKEN", "B"] }, env_names: { old: ["B"], new: ["B", "TOKEN"] } }, "Variables: TOKEN, B"],
    ["changed", { name: { old: "a", new: "b" }, language: { old: "bash", new: "python" } }, "Renamed to b · Language: python"],
    ["changed", { command: { old: "a", new: "x".repeat(200) } }, `Command: ${"x".repeat(59)}…`],
  ])("%s %j", (action, changes, words) => expect(summary(entry(action, changes))).toBe(words));

  it("shows values as people write them", () => expect([null, [], ["a", "b"], true, 3].map(showValue)).toEqual(["—", "—", "a, b", "yes", "3"]));
});

describe("the lines that differ", () => {
  it("finds added, removed and kept lines", () => expect(shown("a\nb\nc\nd", "a\nx\nc\nd\ne")).toEqual([" a", "-b", "+x", " c", " d", "+e"]));

  it("leaves out unchanged lines far from a change", () => {
    const after = many.map((line, i) => (i === 10 ? "changed" : line));
    expect(shown(many.join("\n"), after.join("\n"))).toEqual(["~7 unchanged lines", " line 7", " line 8", " line 9", "-line 10", "+changed", " line 11", " line 12", " line 13", "~6 unchanged lines"]);
  });

  it("handles nothing, the same text, and versions too big to compare line by line", () => {
    expect(lineDiff("", "a\nb")).toMatchObject({ added: 2, removed: 0 });
    expect(lineDiff("a\n", "a")).toMatchObject({ added: 0, removed: 0 });
    const big = (word: string) => Array.from({ length: 3000 }, (_, i) => `${word} ${i}`).join("\n");
    expect(lineDiff(big("old"), big("new"))).toMatchObject({ added: 3000, removed: 3000 });
  });
});
