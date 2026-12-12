/**
 * The boundary rules (kernel contract §7): a package's files reach another package only through
 * its public entry (its `index.ts`, or a package export), and never its entities or tables; an
 * extension's files reach the outside only through `outbound(ctx)`. Tests and test
 * helpers may reach in. Each rule reads one file's text; `check-boundaries.ts` runs them.
 */

import { createI18n } from '@buffcore/i18n';
import { en } from './boundaries.en.ts';
import es from './boundaries.es.json' with { type: 'json' };

const t = createI18n({ catalogs: [{ en, es }] }).forLocale(
  process.env.LANG?.startsWith('es') ? 'es' : 'en',
);

/** One package as the check sees it: its folder, and what is its alone. */
export interface Owned {
  key: string;
  /** Its folder: absolute, with forward slashes. */
  dir: string;
  /** Its public entry as the message names it: a path in this repository, or a package export. */
  entry: string;
  tables: readonly string[];
  /** The names its entities are declared under (`const Note = defineEntity(…)`). */
  entities: readonly string[];
  /** The names its public entry exports. */
  exports: readonly string[];
  /** Made with `defineExtension`: it reaches the outside only through `outbound(ctx)`. */
  extension?: boolean;
}

export interface Reach {
  file: string;
  line: number;
  /** The package reaching in, and the one reached into (for `raw`, the module or `fetch`). */
  from: string;
  to: string;
  /**
   * `added`: the product imports a package a cloud added from outside the repository; `raw`: an
   * extension reaches the network, files or processes past `outbound(ctx)`.
   */
  kind: 'file' | 'entity' | 'sql' | 'added' | 'raw';
  message: string;
}

/** A specifier, from a file, to the file it names (forward slashes), or undefined. */
export type Resolve = (specifier: string, from: string) => string | undefined;

/** Tests and test helpers (`*.test.*`, a `test/` folder, `testing.ts`) may reach in. */
export const isTestFile = (path: string) =>
  /\.test\.[cm]?[jt]sx?$|(^|\/)(test|tests|e2e)\/|(^|\/)testing\.[cm]?[jt]sx?$/.test(path);

/** Tools run while building, never in the app: `scripts/`, `tools/` and config files. */
export const isToolFile = (path: string) =>
  /(^|\/)(scripts|tools)\/|\.config\.[cm]?[jt]s$/.test(path);

/** The package a file is in: the one with the deepest folder holding it (paths as spelled; any case on Windows). */
export function ownerOf(path: string, packages: readonly Owned[]): Owned | undefined {
  const same = (s: string) => (process.platform === 'win32' ? s.toLowerCase() : s);
  let found: Owned | undefined;
  for (const p of packages) {
    if (!same(path).startsWith(same(`${p.dir}/`))) continue;
    if (!found || p.dir.length > found.dir.length) found = p;
  }
  return found;
}

const group = (m: RegExpMatchArray, i = 1) => m[i] ?? '';
const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length;

/** The names a package's source declares its entities under. */
export const entityNames = (text: string) =>
  [...text.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*defineEntity\(/g)].map((m) => group(m));

/** A list's names (`a, type B, c as d`): each as exported (`a`, `B`, `c`) or as named here (`d`). */
const listed = (list: string, side: 'exported' | 'local') =>
  list
    .split(',')
    .map((part) => part.trim().replace(/^type\s+/, ''))
    .filter(Boolean)
    .map((part) => {
      const [name = '', alias = name] = part.split(/\s+as\s+/);
      return side === 'exported' ? name : alias;
    });

/** The names a public entry exports: declared (`export const x`) and listed (`export { x as y }`). */
export function exportNames(text: string): string[] {
  const declared =
    /\bexport\s+(?:(?:async|default|declare)\s+)*(?:const|let|function\*?|class|type|interface|enum)\s+([\w$]+)/g;
  const lists = [...text.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)];
  return [
    ...[...text.matchAll(declared)].map((m) => group(m)),
    ...lists.flatMap((m) => listed(group(m), 'local')),
  ];
}

/** Each import and re-export: its line, the specifier, and the names it takes (`default` too). */
export function importsOf(text: string): { line: number; spec: string; names: string[] }[] {
  const found: { line: number; spec: string; names: string[] }[] = [];
  const statements = /(^|[\n;])\s*((?:import|export)\b[^'"`;]*?\bfrom\s*)['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(statements)) {
    const head = group(m, 2);
    const clause = head.replace(/^(import|export)\s+(type\s+)?/, '').replace(/\bfrom\s*$/, '');
    const names = listed(clause.match(/\{([^}]*)\}/)?.[1] ?? '', 'exported');
    if (/^[\w$]+\s*(,|$)/.test(clause.trim())) names.push('default');
    const line = lineAt(text, m.index + m[0].indexOf(head));
    found.push({ line, spec: group(m, 3), names });
  }
  // `import './x.ts'` and `import('./x.ts')`: a file reached, no names.
  for (const m of text.matchAll(/\bimport\s*(?:\(\s*)?['"]([^'"]+)['"]/g)) {
    found.push({ line: lineAt(text, m.index), spec: group(m), names: [] });
  }
  return found;
}

/** Comments and string literals (a quoted string ends at its line). */
const TOKENS =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;

/** The string literals in a source, comments left out. */
export function literals(text: string): { line: number; value: string }[] {
  return [...text.matchAll(TOKENS)]
    .filter((m) => !m[0].startsWith('/'))
    .map((m) => ({ line: lineAt(text, m.index), value: m[0].slice(1, -1) }));
}

/** SQL text: a statement, a table lock, or a subquery (`(select …)`) another query joins. */
const SQL = /^\s*(?:\(\s*)?(select|insert|update|delete|with|lock)\s/i;
const TABLE = /\b(?:from|join|into|update|table)\s+"?([a-z_][a-z0-9_]*)/gi;
const BUILDER =
  /\b(?:selectFrom|insertInto|updateTable|deleteFrom|innerJoin|leftJoin|rightJoin|fullJoin)\(\s*['"`]([a-z_]\w*)/g;

/** Each table a source's SQL names: in SQL text, and in a query builder's table argument. */
export function tablesIn(text: string): { line: number; table: string }[] {
  const found: { line: number; table: string }[] = [];
  for (const { line, value } of literals(text)) {
    if (!SQL.test(value)) continue;
    for (const m of value.matchAll(TABLE)) {
      found.push({ line: line + lineAt(value, m.index) - 1, table: group(m).toLowerCase() });
    }
  }
  for (const m of text.matchAll(BUILDER)) {
    found.push({ line: lineAt(text, m.index), table: group(m) });
  }
  return found;
}

/** A module's, in a message: `identity's`, `profiles'`. */
const of = (to: Owned) => (to.key.endsWith('s') ? `${to.key}'` : `${to.key}'s`);

const useServices = (to: Owned) =>
  `call ${of(to)} public services (${to.entry}) instead, or ask ${to.key} for one`;

/** One import's reach-ins: entities by name, and a file past the public entry. */
function importReaches(
  imported: { spec: string; names: string[] },
  target: string,
  to: Owned,
): Pick<Reach, 'kind' | 'message'>[] {
  const entities = imported.names.filter((n) => to.entities.includes(n));
  const reaches = entities.map((name) => ({
    kind: 'entity' as const,
    message: `imports ${of(to)} entity ${name}: ${useServices(to)}`,
  }));
  const viaEntry = !imported.spec.startsWith('.') || /\/index\.[cm]?[jt]sx?$/.test(target);
  const others = imported.names.filter((n) => !entities.includes(n));
  if (viaEntry || (entities.length && !others.length)) return reaches;
  const file = target.slice(to.dir.length + 1);
  const missing = others.filter((n) => !to.exports.includes(n));
  const message = missing.length
    ? `imports ${of(to)} file ${file}: its public entry (${to.entry}) doesn't offer ${missing.join(', ')} yet; ask ${to.key} for a service`
    : `imports ${of(to)} file ${file}: import ${others.join(', ') || 'it'} from ${of(to)} public entry (${to.entry})`;
  return [...reaches, { kind: 'file', message }];
}

/** The network, files and processes, with or without `node:`: an extension imports none. */
const RAW_MODULES =
  /^(node:)?(http|https|http2|net|tls|dns|dgram|child_process|fs|fs\/promises|worker_threads)$/;
/** These public services bypass an extension's reads grant; only product code may import them. */
const CLOSED_PROFILE_EXPORTS = ['listProfiles', 'findProfiles', 'seedProfile', 'PROFILES_SQL'];
/** A call to `fetch` itself (or `globalThis.fetch`), not to another object's method of that name. */
const FETCH = /(?<![\w$.])(?:(?:globalThis|window|self)\.)?fetch\s*\(/g;
const OUTBOUND =
  'an extension has no raw network, file or process access: call out through outbound(ctx), to the hosts its grant names';

/**
 * An extension's raw access past `outbound(ctx)`: a call to `fetch`, and an import of the network,
 * files or processes. Comments and strings are blanked first, so prose never matches.
 */
export function rawAccessIn(file: string, text: string, from: Owned): Reach[] {
  const reach = (line: number, to: string, what: string): Reach => {
    const message = `${what}: ${OUTBOUND}`;
    return { file, line, from: from.key, to, kind: 'raw', message };
  };
  const code = text.replace(TOKENS, (token) => token.replace(/[^\n]/g, ' '));
  return [
    ...importsOf(text)
      .filter(({ spec }) => RAW_MODULES.test(spec))
      .map(({ line, spec }) => reach(line, spec, `imports ${spec}`)),
    ...[...code.matchAll(FETCH)].map((m) => reach(lineAt(code, m.index), 'fetch', 'calls fetch')),
  ];
}

/**
 * Every reach-in one package's file makes, and an extension's raw access. Files outside every
 * package, and tests, aren't held; nor an extension's tools.
 */
export function reachesIn(
  file: string,
  text: string,
  packages: readonly Owned[],
  resolve: Resolve,
): Reach[] {
  const from = ownerOf(file, packages);
  if (!from || isTestFile(file)) return [];
  const own = file.slice(from.dir.length + 1);
  const reaches = from.extension && !isToolFile(own) ? rawAccessIn(file, text, from) : [];
  for (const imported of importsOf(text)) {
    if (from.extension && imported.spec === '@buffcore/modules/profiles') {
      // No names (`* as p`, `export *`, `import()`) or a default reach everything profiles exports.
      const whole = imported.names.length === 0 || imported.names.includes('default');
      const closed = whole
        ? ['*']
        : imported.names.filter((n) => CLOSED_PROFILE_EXPORTS.includes(n));
      for (const name of closed) {
        reaches.push({
          file,
          line: imported.line,
          from: from.key,
          to: 'profiles',
          kind: 'file',
          message: t('boundaries.profilesClosed', { name }),
        });
      }
    }
    const target = resolve(imported.spec, file);
    const to = target ? ownerOf(target, packages) : undefined;
    if (!target || !to || to === from) continue;
    const at = { file, line: imported.line, from: from.key, to: to.key };
    reaches.push(...importReaches(imported, target, to).map((r) => ({ ...at, ...r })));
  }
  // A migration may move rows from one owner's table to another's, once (it is reviewed like any
  // migration); code that runs every day may not.
  const migration = /(^|\/)migrations\//.test(file);
  for (const { line, table } of migration ? [] : tablesIn(text)) {
    const to = packages.find((p) => p !== from && p.tables.includes(table));
    if (!to) continue;
    const message = `SQL names ${of(to)} table ${table}: ${useServices(to)}`;
    reaches.push({ file, line, from: from.key, to: to.key, kind: 'sql', message });
  }
  return reaches;
}
