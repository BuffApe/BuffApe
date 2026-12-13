import { dirname, resolve } from 'node:path';
import { CJK_PSEUDO_LOCALE, PSEUDO_LOCALES } from '@buffcore/i18n';
import { generatedIntlLoaders } from '../intl-locales.ts';
import { codeReferences } from './milestone-references.ts';
import { inProse, tokenize } from './milestone-tokens.ts';
import {
  code,
  type Imports,
  reexports,
  type SourceFiles,
  type SurfaceEntry,
} from './snapshot-bundle.ts';

function lazyViews(source: string, edges: Imports) {
  const tokens = tokenize(source, true);
  const views = new Map<string, string>();
  const imports = new Set<string>();
  if (!tokens || !/^import \{[\w\s,]*\blazy\b[\w\s,]*} from "react";$/m.test(source))
    return { views, imports };
  const declaration =
    /^export const (\w+) = lazy\(\s*\(\) => import\("(\.\.?\/[^"?\\]+)"\)\.then\(\(m\) => \(\{\s*default: m\.\1,?\s*}\)\)\s*\);$/gm;
  for (const { 1: name, 2: spec, index } of source.matchAll(declaration)) {
    if (!name || !spec || inProse(tokens.prose, index)) continue;
    const targets = edges.filter((edge) => edge.original === spec);
    const [target] = targets;
    if (!target || targets.length !== 1 || target.external || target.kind !== 'dynamic-import')
      continue;
    views.set(name, target.path);
    imports.add(spec);
  }
  return { views, imports };
}

export async function registry(file: string, edges: Imports, deps: SourceFiles, eager: boolean) {
  const source = await code(file, deps);
  const exports = reexports(source);
  if (!exports) return;
  const lazy = lazyViews(source, edges);
  const named = lazy.views;
  const imported = new Set<string>();
  for (const match of exports) {
    const [, bindings, specifier] = match;
    if (!bindings || !specifier) return;
    const spec = JSON.parse(specifier) as string;
    const targets = edges.filter((edge) => edge.original === spec);
    const target = targets[0]?.path;
    if (!target || targets.some((edge) => edge.path !== target)) return;
    if (bindings !== '*') {
      for (const binding of bindings.slice(1, -1).split(',')) {
        const [, original, alias] = /^\s*([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(binding) ?? [];
        if (!original) return;
        named.set(alias ?? original, target);
      }
    }
    imported.add(spec);
  }
  const body = source.split('');
  for (const { index, 0: statement } of exports) body.fill(' ', index, index + statement.length);
  const refs = codeReferences(body.join(''), true);
  if (typeof refs === 'string') return;
  const used = new Set(refs.map(([, spec]) => spec));
  return {
    named,
    lazy: lazy.imports,
    setup: edges.filter(
      ({ original }) =>
        !original ||
        !(eager ? lazy.imports.has(original) : imported.has(original) && !used.has(original)),
    ),
  };
}

export async function registryConsumer(
  entry: SurfaceEntry,
  consumer: string,
  imports: Imports,
  deps: SourceFiles,
) {
  const app = entry.surface === 'app';
  if (consumer !== resolve(dirname(entry.registry), app ? 'scene.tsx' : 'index.tsx')) return false;
  const source = await code(consumer, deps);
  const tokens = tokenize(source, true);
  if (!tokens) return false;
  const { code: body, prose } = tokens;
  const factory = app ? 'createScene' : 'createPrototype';
  const shell = app ? 'app' : 'admin';
  const module = `@buffcore/${shell}-shell/prototype`;
  const resolved = imports.find(({ original }) => original === module)?.path;
  if (
    !resolved ||
    !new RegExp(`(?:^|/)(?:packages/|node_modules/@buffcore/)${shell}-shell/`).test(resolved)
  )
    return false;
  const matches = (pattern: RegExp) =>
    [...body.matchAll(pattern)].filter(({ index }) => !inProse(prose, index));
  const input = matches(/^import \* as views from "\.\/views(?:\.ts)?";$/gm)[0];
  const factoryImport = matches(/^import \{ (\w+) } from "(@buffcore\/[\w/-]+)";$/gm);
  const [call] = matches(new RegExp(`\\b${factory}\\(\\{`, 'g'));
  const views = matches(/\bviews\b/g);
  const property = views[1]?.index;
  if (
    !input ||
    !call ||
    property === undefined ||
    views.length !== 2 ||
    !factoryImport.some(([, name, spec]) => name === factory && spec === module) ||
    matches(new RegExp(`\\b${factory}\\b`, 'g')).length !== 2 ||
    !/^[{,]\s*$/.test(body.slice(0, property).trimEnd().slice(-1)) ||
    !/^\s*[,}]/.test(body.slice(property + 'views'.length))
  )
    return false;
  const start = call.index + call[0].length;
  if (property < start) return false;
  let depth = 1;
  for (let i = start; i < property; i++) {
    if (inProse(prose, i)) continue;
    if ('({['.includes(body.charAt(i))) depth++;
    if (')}]'.includes(body.charAt(i)) && --depth < 1) return false;
  }
  return depth === 1;
}

export async function knownDeferred(
  entry: SurfaceEntry,
  file: string,
  edges: Imports,
  locales: readonly string[],
  deps: SourceFiles,
) {
  if (entry.surface === 'admin')
    return (
      file === resolve(entry.dir, 'src/main.tsx') &&
      edges.every(({ original }) => original === './prototype/index.tsx')
    );
  if (file !== resolve(entry.dir, 'src/i18n/intl-locales.gen.ts')) return false;
  const pseudo: readonly string[] = [...PSEUDO_LOCALES, CJK_PSEUDO_LOCALE];
  const product = locales.filter((locale) => !pseudo.includes(locale));
  return (
    (await deps.read(file)).toString('utf8').replaceAll('\r\n', '\n') ===
    generatedIntlLoaders(entry.dir, product)
  );
}
