/** Reading script files: the language from the name or the first line, odd encodings, and files that aren't scripts. */

import { describe, expect, it } from "vitest";
import { fileNameOf, languageOf, readScriptFile } from "../src/views/script-file.js";

const LANGUAGES = [
  { id: "bash", label: "Bash", extensions: [".sh", ".bash"], available: true },
  { id: "python", label: "Python", extensions: [".py"], available: true },
  { id: "powershell", label: "PowerShell", extensions: [".ps1"], available: true },
];
const read = (parts: BlobPart[], name: string) => readScriptFile(new File(parts, name), LANGUAGES);

describe("script files", () => {
  it.each([
    ["a.SH", "", "bash"],
    ["archive.tar.py", "", "python"],
    ["backup", "#!/bin/sh\necho", "bash"],
    ["backup", "#!/usr/bin/env python3.12\n", "python"],
    ["backup", "#!/usr/bin/env -S python3 -u\n", "python"],
    ["backup.py", "#!/bin/bash\n", "python"], // the extension wins, as it does on the server
    ["notes.txt", "echo hi", null],
    ["backup", "#!/usr/bin/fish\n", null],
  ])("%s starting %j is %s", (name, code, language) => expect(languageOf(name, code, LANGUAGES)).toBe(language));

  it("names the script after its file", async () => {
    expect((await read(["x"], "sync__all-files.v2.sh")).name).toBe("Sync all files.v2");
    expect((await read(["x"], ".profile")).name).toBe(".profile");
  });

  it.each([
    ["Merge ready pull requests", "python", "merge-ready-pull-requests.py"],
    ["Backup (daily) / DB #2", "bash", "backup-daily-db-2.sh"],
    ["../../etc/passwd", "bash", "etc-passwd.sh"],
    ["Café v1.2", "python", "café-v1.2.py"],
    ["***", "bash", "script.sh"],
    ["Odd", "cobol", "odd.txt"],
  ])("%s in %s downloads as %s", (name, language, file) => expect(fileNameOf({ name, language }, LANGUAGES)).toBe(file));

  it("reads UTF-8 with a BOM and the UTF-16 that Windows PowerShell saves", async () => {
    expect((await read([new Uint8Array([0xef, 0xbb, 0xbf]), "é"], "a.sh")).code).toBe("é");
    const utf16 = new Uint8Array([0xff, 0xfe, ...[..."ls\r\n"].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(await read([utf16], "a.ps1")).toEqual({ code: "ls\n", language: "powershell", name: "A" });
  });

  it("refuses files that are too big, empty or not text", async () => {
    await expect(read(["x".repeat(500 * 1024 + 1)], "big.sh")).rejects.toThrow("too big");
    await expect(read([" \n"], "a.sh")).rejects.toThrow("is empty");
    await expect(read([new Uint8Array([0xc3, 0x28])], "a.sh")).rejects.toThrow("isn't a text file");
  });
});
