/** Variables as rows: read like the server reads them, written back without losing anything. */

import { describe, expect, it } from "vitest";
import { isSecret, newVariable, parseVariables, pasteVariables, variablesProblem, variablesSummary, variablesText } from "../src/views/env-text.js";

const pairs = (env: string) => parseVariables(env).filter((v) => v.line === undefined).map((v) => [v.name, v.value]);

describe("variables", () => {
  it("reads KEY=VALUE lines the way the server does", () => {
    expect(pairs("A=1\r\n# B=2\n\nexport C = 'three' \nD=4=4\nnonsense\n=x\nE=")).toEqual([["A", "1"], ["C", "three"], ["D", "4=4"], ["E", ""]]);
  });

  it("writes them back with comments kept, blank rows dropped, and spaces and quotes safe", () => {
    expect(variablesText([...parseVariables("# note\nA=1"), newVariable(), newVariable("B", " x ")])).toBe('# note\nA=1\nB=" x "');
    for (const value of ["", " x ", '"q"', "'q'", '"', "a=b", "it's"]) expect(pairs(variablesText([newVariable("V", value)]))).toEqual([["V", value]]);
  });

  it("says what is wrong with a name", () => {
    expect(variablesProblem([newVariable("A", "1"), newVariable()])).toBeNull();
    expect(variablesProblem([newVariable("", "1")])).toBe("Give every variable a name.");
    expect(variablesProblem([newVariable("A B", "1")])).toContain("“A B” can't be");
    expect(variablesProblem([newVariable("A", "1"), newVariable("A ", "2")])).toBe("A is there twice.");
  });

  it("hides what looks secret, and nothing else", () => {
    for (const name of ["GITHUB_TOKEN", "API_KEY", "db_password", "SMTP_PASS", "ClientSecret"]) expect(isSecret(newVariable(name))).toBe(true);
    for (const name of ["REPOS", "AUTHORS", "MERGE", "MONKEY", "BYPASS_RULES"]) expect(isSecret(newVariable(name))).toBe(false);
    expect(parseVariables("DB=postgres://me:pw@host/x\nURL=https://host/x").map(isSecret)).toEqual([true, false]);
  });

  it("turns pasted lines into rows, and updates names already there", () => {
    const rows = [newVariable("A", "old"), newVariable()];
    expect(pasteVariables(rows, rows[1]!.id, "A=new\n# hi\nB=2\nC=3").map((v) => [v.name, v.value])).toEqual([["A", "new"], ["B", "2"], ["C", "3"]]);
  });

  it("counts empty ones apart", () => {
    expect(["", "# x", "A=1", "A=\nB=2\nC=3"].map(variablesSummary)).toEqual(["None", "None", "1 set", "2 set, 1 empty"]);
  });
});
