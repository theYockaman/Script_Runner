/** Schedules in words and as form choices: the common ones exactly, anything else left as cron. */

import { describe, expect, it } from "vitest";
import { choiceOf, cronOf, inWords } from "../src/shell/schedule.js";

// Times follow the device's locale; a narrow no-break space may sit before AM and PM.
const words = (cron: string) => inWords(cron)?.replace(/ /g, " ") ?? null;

describe("schedules", () => {
  it.each([
    ["0 * * * *", "Every hour"],
    ["5 * * * *", "Every hour at :05"],
    ["* * * * *", "Every minute"],
    ["*/15 * * * *", "Every 15 minutes"],
    ["0 2 * * *", "Every day at 2:00 AM"],
    ["@daily", "Every day at 12:00 AM"],
    ["30 9 * * 1-5", "Weekdays at 9:30 AM"],
    ["30 9 * * mon-fri", "Weekdays at 9:30 AM"],
    ["0 18 * * 7", "Sundays at 6:00 PM"],
    ["0 8 * * 1,3", "Mon, Wed at 8:00 AM"],
    ["0 8 * * 2-6", "Tue, Wed, Thu, Fri, Sat at 8:00 AM"],
    ["0 6 1 * *", "Day 1 of every month at 6:00 AM"],
  ])("%s is %s", (cron, text) => expect(words(cron)).toBe(text));

  it.each(["*/7 * * * *", "0 0 1 1 *", "0 9-17 * * *", "0 0 13 * 5", "0 8 * * 5-1", "0 8 * * */2", "70 2 * * *", "0 0 2 * * *", "nonsense"])("%s is left as cron", (cron) =>
    expect(inWords(cron)).toBeNull(),
  );

  it("goes from a choice to cron and back", () => {
    for (const cron of ["15 * * * *", "0 2 * * *", "30 17 * * 1-5", "0 8 * * 6"]) expect(cronOf(choiceOf(cron))).toBe(cron);
    expect(choiceOf("").kind).toBe("none");
    expect(choiceOf("*/5 * * * *").kind).toBe("custom");
  });
});
