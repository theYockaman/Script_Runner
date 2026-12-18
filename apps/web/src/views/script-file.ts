/**
 * Script files in the browser, both ways. Reading one someone picked or dropped: its text, the language it is in and a
 * name for it (the text becomes the script's code, so nothing is uploaded until the form is saved). And saving a
 * script's code as a file.
 */

import type { Language, Script } from "../api/scripts-api.js";

/** Far more than any script; a bigger file is almost surely the wrong one. */
const MAX_BYTES = 500 * 1024;

/** The program in a first line such as `#!/usr/bin/env python3`, as a language id. */
const SHEBANGS: [RegExp, string][] = [
  [/^(ba)?sh$/, "bash"], [/^python[\d.]*$/, "python"], [/^node$/, "node"], [/^tsx$/, "typescript"],
  [/^pwsh$/, "powershell"], [/^ruby$/, "ruby"], [/^perl$/, "perl"], [/^php$/, "php"],
];

export interface ScriptFile {
  code: string;
  /** A language id, or null when neither the file name nor its first line says. */
  language: string | null;
  /** "Backup daily" for `backup-daily.sh`. */
  name: string;
}

/** The language of a file, by its extension, then by its `#!` line. */
export function languageOf(fileName: string, code: string, languages: Language[]): string | null {
  const extension = /\.[^.]+$/.exec(fileName.toLowerCase())?.[0];
  const known = languages.find((l) => extension && l.extensions.includes(extension));
  if (known) return known.id;
  const words = /^#!\s*(.+)/.exec(code)?.[1]?.trim().split(/\s+/).map((word) => word.split("/").at(-1)!) ?? [];
  const program = words[0] === "env" ? words.slice(1).find((word) => !word.startsWith("-")) : words[0];
  return SHEBANGS.find(([pattern]) => program && pattern.test(program))?.[1] ?? null;
}

/** Read `file`; throws with a message for the user when it can't be a script. */
export async function readScriptFile(file: File, languages: Language[]): Promise<ScriptFile> {
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is too big for a script (the limit is 500 KB).`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Windows PowerShell saves UTF-16, which starts with FF FE.
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "utf-8";
  let code: string;
  try {
    code = new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n");
  } catch {
    code = "\0";
  }
  if (code.includes("\0")) throw new Error(`${file.name} isn't a text file, so it can't run as a script.`);
  if (!code.trim()) throw new Error(`${file.name} is empty.`);
  const words = file.name.replace(/(.)\.[^.]+$/, "$1").replace(/[-_\s]+/g, " ").trim();
  return { code, language: languageOf(file.name, code, languages), name: words.charAt(0).toUpperCase() + words.slice(1) };
}

/** A file name for a script's code: "backup-daily.sh" for "Backup daily" in Bash. */
export function fileNameOf(script: Pick<Script, "name" | "language">, languages: Language[]): string {
  const extension = languages.find((l) => l.id === script.language)?.extensions[0] ?? ".txt";
  const words = script.name.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, "-").replace(/^[-.]+|[-.]+$/g, "");
  return (words || "script").slice(0, 100) + extension;
}

/** Save text as a file, the way the browser saves any download. */
export function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // once the browser has surely started on it
}
