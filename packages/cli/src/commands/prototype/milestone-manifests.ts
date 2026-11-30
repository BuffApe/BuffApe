import type { Reference } from './milestone-references.ts';

/** R2's reading of a package manifest and a tsconfig: what they point at, or blocked. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const ENTRIES = ['main', 'module', 'source', 'browser', 'react-native'] as const;

/**
 * `package.json`: every entry field and every `exports` and `imports` target is a reference.
 * A remapping object (`browser`, `react-native`) or a subpath pattern blocks.
 */
export function manifestReferences(text: string): Reference[] | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return;
  }
  if (!isRecord(value)) return;
  const found: Reference[] = [];
  for (const field of ENTRIES) {
    const entry = value[field];
    if (entry === undefined) continue;
    if (typeof entry !== 'string') return;
    found.push(['entry', entry]);
  }
  for (const field of ['exports', 'imports']) {
    const targets = leaves(value[field]);
    if (!targets || targets.some((target) => target.includes('*'))) return;
    for (const target of targets) found.push(['entry', target]);
  }
  return found;
}

/** Every string in a conditions tree; `null` excludes a path; anything else is unreadable. */
function leaves(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return [];
  if (typeof value === 'string') return [value];
  const items = Array.isArray(value) ? value : isRecord(value) ? Object.values(value) : undefined;
  if (!items) return;
  const found: string[] = [];
  for (const item of items) {
    const more = leaves(item);
    if (!more) return;
    found.push(...more);
  }
  return found;
}

/** Options that remap an import the scan would otherwise resolve as written. */
const REMAPS = ['paths', 'baseUrl', 'rootDirs', 'moduleSuffixes'];

/**
 * A tsconfig (JSON with comments): `extends` and `references` are followed, and what they name is
 * read as a tsconfig too; a remapping option blocks.
 */
export function tsconfigReferences(text: string): Reference[] | undefined {
  let value: unknown;
  try {
    value = JSON.parse(withoutComments(text));
  } catch {
    return;
  }
  if (!isRecord(value)) return;
  const options = value.compilerOptions ?? {};
  if (!isRecord(options) || REMAPS.some((option) => option in options)) return;
  const found: Reference[] = [];
  const extended = value.extends === undefined ? [] : [value.extends].flat();
  for (const entry of extended) {
    if (typeof entry !== 'string') return;
    found.push(['tsconfig', entry]);
  }
  const projects = value.references ?? [];
  if (!Array.isArray(projects)) return;
  for (const project of projects) {
    const path = isRecord(project) ? project.path : undefined;
    if (typeof path !== 'string' || path.startsWith('/')) return;
    const relative = path.startsWith('.') ? path : `./${path}`;
    found.push([
      'tsconfig',
      relative.endsWith('.json') ? relative : `${relative.replace(/\/$/, '')}/tsconfig.json`,
    ]);
  }
  return found;
}

/** JSON with comments and trailing commas, as tsconfig allows, made plain JSON outside strings. */
export function withoutComments(text: string): string {
  let out = '';
  for (let index = 0; index < text.length; index++) {
    const char = text[index] as string;
    if (char === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      out += text.slice(index, end + 1);
      index = end;
    } else if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index++;
      out += '\n';
    } else if (char === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2);
      if (end < 0) throw new Error('Unclosed comment');
      index = end + 1;
    } else out = char === '}' || char === ']' ? out.replace(/,\s*$/, '') + char : out + char;
  }
  return out;
}
