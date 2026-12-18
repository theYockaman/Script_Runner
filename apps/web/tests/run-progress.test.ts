/** Progress lines: the last one counts, and they stay out of the output shown. */

import { describe, expect, it } from "vitest";
import { progressOf, seconds, stepsOf, withoutProgress } from "../src/views/run-progress.js";

describe("run progress", () => {
  it.each([
    ["[progress] 3/10 Copying files", { value: 3, max: 10, text: "Copying files" }],
    ["[progress] 45%", { value: 45, max: 100, text: "" }],
    ["[progress] 1/4\nworking\n[progress] 2.5 / 4 Two\r\nmore", { value: 2.5, max: 4, text: "Two" }],
    ["[progress] 12/10", { value: 10, max: 10, text: "" }],
  ])("reads %j", (out, progress) => expect(progressOf(out)).toEqual(progress));

  it.each(["", "3/10", "see [progress] 3/10", "[progress] soon", "[progress] 1/0", "[progress] 7"])("finds none in %j", (out) => expect(progressOf(out)).toBeNull());

  it("leaves the lines out of the output", () => {
    expect(withoutProgress("one\n[progress] 1/2 A\ntwo\n[progress] 2/2\n")).toBe("one\ntwo\n");
  });

  it("says how far along in a few characters, or in words", () => {
    expect(stepsOf({ value: 10, max: 14, text: "Merging" })).toBe("10/14");
    expect(stepsOf({ value: 13.5, max: 14, text: "" }, true)).toBe("13 of 14");
    expect(stepsOf({ value: 44.6, max: 100, text: "" })).toBe("45%");
  });

  it("says how long in words", () => expect([0, 3, 60, 125].map(seconds)).toEqual(["under 1 s", "3 s", "1 min 0 s", "2 min 5 s"]));
});
