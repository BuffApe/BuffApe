import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ExtensionGrant, ProductConfig } from '@buffcore/config';
import { configObject, literalGrants } from './config-text.ts';
import { literalString } from './config-tokens.ts';

// The grants live in `buffcore.config.ts`, under `extensions`, reviewed in the product's
// repository like any change (EXTENSIONS.md). `ape add` and `ape remove` rewrite that block only.

export type Grants = Record<string, ExtensionGrant>;

/** buffcore.config.ts as the file says now: a fresh import, never a copy this process loaded before. */
export async function readConfig(root: string): Promise<ProductConfig> {
  const url = `${pathToFileURL(join(root, 'buffcore.config.ts')).href}?grants=${randomUUID()}`;
  return (await import(url)).default as ProductConfig;
}

/** The grants as the file says now. */
export async function readGrants(root: string): Promise<Grants> {
  return { ...((await readConfig(root)).extensions ?? {}) };
}

const quote = (value: string) => (/[\\'\r\n]/.test(value) ? JSON.stringify(value) : `'${value}'`);
const names = (list: readonly string[] = []) => `[${list.map(quote).join(', ')}]`;

/** One extension's grant, on one line when it fits. */
function entry(key: string, grant: ExtensionGrant): string {
  const parts = [`package: ${quote(grant.package)}`, `reads: ${names(grant.reads)}`];
  parts.push(`hosts: ${names(grant.hosts)}`);
  if (grant.places?.length) parts.push(`places: ${names(grant.places)}`);
  if (grant.uploads?.length) parts.push(`uploads: ${names(grant.uploads)}`);
  const line = `    ${key}: { ${parts.join(', ')} },`;
  if (line.length <= 100) return line;
  return [`    ${key}: {`, ...parts.map((p) => `      ${p},`), '    },'].join('\n');
}

const COMMENT =
  '  // What each extension may do, written by `ape add` after showing it (EXTENSIONS.md).';

// A property's comma can follow whitespace and comments. Keep those comments when editing.
const COMMA = /^(?:\s|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)*,/;

/**
 * `buffcore.config.ts` with one top-level field set to `value` (`name: …`, already written) or
 * removed (null): replaced where it is, added before the end with its `comment`, or taken out
 * with that comment. Every other byte stays.
 */
export function withField(text: string, name: string, value: string | null, comment: string) {
  const { object, fields } = configObject(text);
  const field = fields.get(name);
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  if (field) {
    const before = text.slice(0, field.start);
    const after = text.slice(field.end);
    if (value !== null) return `${before}${value}${after}`;

    const comma = COMMA.exec(after)?.[0] ?? '';
    const rest = comma ? `${comma.slice(0, -1)}${after.slice(comma.length)}` : after;
    const indent = /(?:^|\n)[ \t]*$/.exec(before);
    const eol = /^[ \t]*\r?\n/.exec(rest);
    if (!indent || !eol) return before + rest;
    const head = before.slice(0, indent.index + (indent[0].startsWith('\n') ? 1 : 0));
    const said = `${comment}${newline}`;
    return (head.endsWith(said) ? head.slice(0, -said.length) : head) + rest.slice(eol[0].length);
  }
  if (value === null) return text;
  const close = object.end - 1;
  const last = [...fields.values()].at(-1)?.end;
  const comma = last != null && !COMMA.test(text.slice(last, close));
  const before = comma ? `${text.slice(0, last)},${text.slice(last, close)}` : text.slice(0, close);
  const head = before.endsWith(newline) ? before : `${before}${newline}`;
  return `${head}${comment}${newline}  ${value},${newline}${text.slice(close)}`;
}

/** `buffcore.config.ts` with these grants: its block replaced, added before the end, or removed. */
export function withGrants(text: string, grants: Grants): string {
  literalGrants(configObject(text).fields);
  const lines = Object.entries(grants).map(([key, grant]) => entry(key, grant));
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const block = ['extensions: {', ...lines, '  }'].join('\n').replaceAll('\n', newline);
  return withField(text, 'extensions', lines.length ? block : null, COMMENT);
}

const ROOT_COMMENT =
  "  // The package that answers the product's root (/); the admin console opens at /app (ape add).";

/** The package the config's `root` names, as the file says it; none when it names none. */
export function rootOf(text: string): string | undefined {
  const field = configObject(text).fields.get('root');
  const [token, more] = field?.value ?? [];
  if (!field) return undefined;
  if (!token || more) throw new Error('buffcore.config.ts: root must be a plain string');
  return literalString(token.text, () => {
    throw new Error('buffcore.config.ts: root must be a plain string');
  });
}

/** `buffcore.config.ts` with `root` naming `key`, or without it (undefined). */
export const withRoot = (text: string, key: string | undefined) =>
  withField(text, 'root', key === undefined ? null : `root: ${quote(key)}`, ROOT_COMMENT);

/**
 * Set `root` to `key` (`ape add` of a package that answers the root), or take it out when it
 * names `key` (`on` false: `ape remove`, or undoing an add). Another package's `root` stays.
 */
export async function writeRoot(root: string, key: string, on: boolean): Promise<void> {
  const file = join(root, 'buffcore.config.ts');
  const text = await readFile(file, 'utf8');
  const next = on ? withRoot(text, key) : rootOf(text) === key ? withRoot(text, undefined) : text;
  if (next !== text) await writeFile(file, next);
}

export async function writeGrants(root: string, grants: Grants): Promise<void> {
  const file = join(root, 'buffcore.config.ts');
  const text = await readFile(file, 'utf8');
  const next = withGrants(text, grants);
  if (next !== text) await writeFile(file, next);
}
