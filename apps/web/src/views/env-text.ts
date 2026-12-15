/**
 * A script's variables as rows to edit, to and from the `KEY=VALUE` lines the API stores. Read the way the server does
 * (`parse_env_text` in `features/scripts/languages.py`): an `export ` prefix and one pair of quotes are dropped.
 */

/** One variable; or, with `line`, a line that isn't one (a comment, say), which is kept as it is. */
export interface Variable {
  id: number;
  name: string;
  value: string;
  line?: string;
  /** The stored value holds a password (`https://user:pass@host`), so it starts out hidden whatever its name. */
  hidden?: boolean;
}

const SECRET = /token|secret|passw|credential|apikey|(^|_)(key|pass|pwd|auth|dsn)(_|$)/i;
const LOGIN_IN_URL = /:\/\/[^/\s]*:[^/\s]*@/;
let lastId = 0;

export const newVariable = (name = "", value = ""): Variable => ({ id: ++lastId, name, value });

export function parseVariables(env: string): Variable[] {
  return env.split(/\r\n|\r|\n/).filter((line) => line.trim()).map((line) => {
    const text = line.trim().replace(/^export /, "").trim();
    const at = text.indexOf("=");
    const name = text.slice(0, Math.max(at, 0)).trim();
    if (!name || line.trim().startsWith("#")) return { ...newVariable(), line };
    let value = text.slice(at + 1).trim();
    if (value.length >= 2 && value[0] === value.at(-1) && /["']/.test(value[0]!)) value = value.slice(1, -1);
    return { ...newVariable(name, value), hidden: LOGIN_IN_URL.test(value) };
  });
}

/** Back to lines. Rows left blank are dropped; a value that would lose its spaces or quotes is quoted. */
export function variablesText(variables: Variable[]): string {
  return variables.filter((v) => v.line !== undefined || v.name.trim() || v.value).map((v) => {
    if (v.line !== undefined) return v.line;
    const quoted = v.value !== v.value.trim() || /^(["']).*\1$/.test(v.value);
    return `${v.name.trim()}=${quoted ? `"${v.value}"` : v.value}`;
  }).join("\n");
}

/** What is wrong with the names, in words, or null. */
export function variablesProblem(variables: Variable[]): string | null {
  const seen = new Set<string>();
  for (const { name, value, line } of variables) {
    const key = name.trim();
    if (line !== undefined || (!key && !value)) continue;
    if (!key) return "Give every variable a name.";
    if (/[\s=]|^#/.test(key)) return `“${key}” can't be a variable's name: leave out spaces, = and #.`;
    if (seen.has(key)) return `${key} is there twice.`;
    seen.add(key);
  }
  return null;
}

/** Whether a variable's value should be hidden until someone asks to see it. */
export const isSecret = (variable: Variable): boolean => variable.hidden === true || SECRET.test(variable.name);

/** Put pasted `KEY=VALUE` lines in place of row `id` (when it is blank) or after it; names already there get the new value. */
export function pasteVariables(variables: Variable[], id: number, text: string): Variable[] {
  const pasted = new Map(parseVariables(text).filter((v) => v.line === undefined).map((v) => [v.name, v]));
  return variables.flatMap((v) => {
    const same = v.id === id ? undefined : pasted.get(v.name.trim());
    if (same) return [{ ...v, value: same.value, hidden: same.hidden }];
    if (v.id !== id) return [v];
    const added = [...pasted.values()].filter((p) => !variables.some((old) => old.id !== id && old.name.trim() === p.name));
    return v.name || v.value ? [v, ...added] : added;
  });
}

/** "2 set, 1 empty", or "None". */
export function variablesSummary(env: string): string {
  const values = new Map(parseVariables(env).filter((v) => v.line === undefined).map((v) => [v.name, v.value]));
  const empty = [...values.values()].filter((value) => !value).length;
  const set = values.size - empty;
  return [set ? `${set} set` : "", empty ? `${empty} empty` : ""].filter(Boolean).join(", ") || "None";
}
