import { badFile } from './errors.ts';

/**
 * Front matter: a small YAML subset between `---` lines, read without a dependency. It takes
 * `key: value` lines, with a value a string (plain, "double" as JSON, or 'single'), a number, a
 * boolean or null; JSON on one line (`[...]`, `{...}`) or a flow list of plain values
 * (`[a, b]`); and one level of nesting: a key with nothing after it, then lines indented two
 * spaces, either `- item` (a list) or `name: value` (a map). Comments (`#`) and blank lines are
 * skipped. Anything else (anchors, block text `|` and `>`, deeper nesting) is refused, naming the
 * line. Reading is line by line with plain string tests and two anchored, linear patterns.
 */

const KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
/** A JSON number (exponents and long digits included), bounded so it can't backtrack. */
const NUMBER = /^-?(?:0|[1-9][0-9]{0,999})(?:\.[0-9]{1,999})?(?:[eE][+-]?[0-9]{1,9})?$/;
/** YAML marks this subset doesn't take, at a value's start. */
const REFUSED = ['|', '>', '&', '*', '!', '%', '@', '`'];

type Value = unknown;

function plainScalar(raw: string): Value {
  const cut = raw.indexOf(' #');
  const text = (cut >= 0 ? raw.slice(0, cut) : raw).trim();
  if (text === 'true' || text === 'false') return text === 'true';
  if (text === 'null' || text === '~') return null;
  // As JSON reads it; past a double's range (`1e999`) it stays the text it was.
  if (NUMBER.test(text) && Number.isFinite(Number(text))) return Number(text);
  return text;
}

function json(raw: string, line: number): Value {
  try {
    return JSON.parse(raw);
  } catch {
    if (!raw.startsWith('[') || !raw.endsWith(']')) throw badFile(line);
    const inner = raw.slice(1, -1).trim();
    return inner ? inner.split(',').map((part) => flowItem(part.trim(), line)) : [];
  }
}

/** A flow list's item: a plain or quoted value, never a list or a map (so nothing nests). */
function flowItem(raw: string, line: number): Value {
  if (raw.startsWith('[') || raw.startsWith('{')) throw badFile(line);
  return scalar(raw, line);
}

/** One value on one line. */
function scalar(raw: string, line: number): Value {
  if (REFUSED.includes(raw.charAt(0))) throw badFile(line);
  if (raw.startsWith('"') || raw.startsWith('[') || raw.startsWith('{')) return json(raw, line);
  if (!raw.startsWith("'")) return plainScalar(raw);
  const inner = raw.slice(1, -1);
  if (raw.length < 2 || !raw.endsWith("'") || inner.replaceAll("''", '').includes("'"))
    throw badFile(line);
  return inner.replaceAll("''", "'");
}

/** A `key: value` line: its key and its raw value (empty when nothing follows the colon). */
function entry(text: string, line: number): [string, string] {
  const at = text.indexOf(':');
  const key = text.slice(0, at);
  const rest = text.slice(at + 1);
  if (at < 1 || !KEY.test(key) || (rest !== '' && !rest.startsWith(' '))) throw badFile(line);
  return [key, rest.trim()];
}

/**
 * A file's front matter and the rest: the data, the body's text, and the body's first line (from
 * 1). A file must start with `---`; refused, naming the line, when the front matter can't be read.
 */
export function readFrontMatter(text: string): {
  data: Record<string, Value>;
  body: string;
  bodyLine: number;
} {
  const lines = text.split('\n');
  const close = lines.indexOf('---', 1);
  if (lines[0] !== '---' || close < 0) throw badFile(1);
  // Null-prototype maps: any name (`constructor`, `__proto__`) is a plain own key.
  const data: Record<string, Value> = Object.create(null);
  let open: { key: string; list?: Value[]; map?: Record<string, Value> } | null = null;
  for (let i = 1; i < close; i++) {
    const line = lines[i] as string;
    const at = i + 1;
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (line.startsWith('  ')) {
      const item = line.trim();
      if (!open) throw badFile(at);
      if (item === '-' || item.startsWith('- ')) {
        if (open.map) throw badFile(at);
        open.list = [...(open.list ?? []), scalar(item.slice(1).trim(), at)];
      } else {
        const [name, raw] = entry(item, at);
        open.map ??= Object.create(null) as Record<string, Value>;
        if (open.list || raw === '' || Object.hasOwn(open.map, name)) throw badFile(at);
        open.map[name] = scalar(raw, at);
      }
      data[open.key] = open.list ?? open.map;
      continue;
    }
    const [key, raw] = entry(line, at);
    if (Object.hasOwn(data, key)) throw badFile(at);
    open = raw === '' ? { key } : null;
    data[key] = raw === '' ? null : scalar(raw, at);
  }
  return { data, body: lines.slice(close + 1).join('\n'), bodyLine: close + 2 };
}

/** A value as JSON, keeping a negative zero (JSON writes it `0`). */
const asJson = (value: Value) => (Object.is(value, -0) ? '-0' : JSON.stringify(value));

const isMap = (value: Value): value is Record<string, Value> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Front matter for data: each value as JSON on its line (a string in double quotes, which YAML
 * reads alike), and a map whose names are plain keys one level down, each value on its line.
 */
export function writeFrontMatter(data: Record<string, Value>): string {
  const lines = ['---'];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    const names = isMap(value) ? Object.keys(value) : [];
    if (isMap(value) && names.length && names.every((name) => KEY.test(name))) {
      lines.push(`${key}:`, ...names.map((name) => `  ${name}: ${asJson(value[name])}`));
    } else lines.push(`${key}: ${asJson(value)}`);
  }
  lines.push('---');
  return lines.join('\n');
}
