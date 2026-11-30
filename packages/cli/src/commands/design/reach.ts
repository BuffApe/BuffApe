// Which scenes a change reaches: a scene's view, found by name in its surface's
// `src/prototype/views.ts`, and the product's files that view imports, followed through relative
// imports. A view from a package (BuffCore's) has no files of the product's.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { screenSurfaces } from '../i18n-screens.ts';
import { fromRoot } from './sources.ts';

/** A relative import's file: as written, or with `.ts`, `.tsx` or `/index.ts(x)` added. */
function resolveFile(from: string, spec: string): string | undefined {
  const base = resolve(dirname(from), spec);
  return [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find(
    (f) => /\.tsx?$/.test(f) && existsSync(f),
  );
}

const RELATIVE = /\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/g;

/** Each view a `views.ts` exports by name, and its file (none for a package's). */
async function viewFiles(file: string): Promise<Map<string, string | undefined>> {
  const views = new Map<string, string | undefined>();
  const text = await readFile(file, 'utf8');
  for (const m of text.matchAll(/export\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    const [, names, spec] = m as unknown as [string, string, string];
    const target = spec.startsWith('.') ? resolveFile(file, spec) : undefined;
    for (const part of names
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)) {
      if (part.startsWith('type ')) continue;
      views.set((part.split(/\s+as\s+/).at(-1) as string).trim(), target);
    }
  }
  return views;
}

/** `file` and the product's files it imports, through relative imports, by path from the root. */
async function closure(root: string, file: string, seen = new Map<string, string>()) {
  const key = fromRoot(root, file);
  if (seen.has(key)) return seen;
  const text = await readFile(file, 'utf8');
  seen.set(key, text);
  for (const [, spec] of text.matchAll(RELATIVE)) {
    const next = resolveFile(file, spec as string);
    if (next) await closure(root, next, seen);
  }
  return seen;
}

/** Each surface's views by name → the product's files each reaches (path → source text). */
export async function viewSources(root: string) {
  const out: Record<string, Map<string, Map<string, string>>> = {};
  for (const { dir } of screenSurfaces(root)) {
    const surface = dir.endsWith('admin') ? 'admin' : 'app';
    const file = join(dir, 'src', 'prototype', 'views.ts');
    const views = existsSync(file) ? await viewFiles(file) : new Map();
    out[surface] = new Map();
    for (const [name, target] of views)
      out[surface].set(name, target ? await closure(root, target) : new Map());
  }
  return out;
}

/** A token's name as a whole word in source text: `'brand-solid'`, `var(--brand-solid)`. */
export const namesToken = (text: string, token: string) =>
  new RegExp(`(^|[^\\w-])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`).test(text);
