/**
 * Reading a script file someone picked or dropped, in the browser: its text, the language it is in and a name for it.
 * The text becomes the script's code, so nothing is uploaded until the form is saved.
 */

import type { Language } from "../api/scripts-api.js";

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
