import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Composition, type ModuleManifest, resolveComposition } from '@buffcore/server';
import { findRoot, loadComposition } from '../project.ts';
import {
  buffcoreModulesDir,
  compositionFile,
  declaredRoles,
  extensionDirs,
  moduleFiles,
  relPath,
  repoRootOf,
} from './inventory-files.ts';
import { type AdminScreen, type AppScreen, adminScreens, appScreens } from './inventory-screens.ts';
import { serviceLines, servicesOf } from './services/list.ts';

/** Where things are defined, read from the files (paths relative to the repository). */
export interface Sources {
  /** Each module's manifest file, by key. */
  modules: Readonly<Record<string, string>>;
  /** The composition's file, where the product declares its roles. */
  composition: string | null;
  /** The roles the composition declares besides the core Owner. */
  roles: readonly string[];
  screens: { app: AppScreen[]; admin: AdminScreen[] };
}

const keys = (o: object | undefined) => Object.keys(o ?? {});

/** The start check's verdict: the order and what was skipped, or why the app wouldn't start. */
function startCheck(composition: Composition) {
  try {
    const resolved = resolveComposition(composition);
    return {
      modules: resolved.modules,
      moduleEvents: resolved.moduleEvents,
      problem: null,
      skipped: resolved.skipped,
      unusedSettings: resolved.unusedSettings,
      added: [...resolved.extensions].filter(([, e]) => e.added).map(([key]) => key),
    };
  } catch (error) {
    const problem = error instanceof Error ? error.message : String(error);
    const added: string[] = [];
    return {
      modules: composition.modules,
      moduleEvents: new Map(),
      problem,
      skipped: [],
      unusedSettings: [],
      added,
    };
  }
}

/** What a module adds through `contributes`: each registry or hook point, with the keys. */
const contributesOf = (m: ModuleManifest) =>
  (m.contributes ?? []).map((c) => ({
    to: c.to,
    keys: 'entries' in c ? Object.keys(c.entries) : [m.key],
  }));

/** The app inventory for people and AI: generated from the manifests, so it can't drift. */
export function inventory(composition: Composition, sources?: Sources) {
  const { product } = composition;
  const { modules, moduleEvents, added, ...start } = startCheck(composition);
  const ownerOf = (m: ModuleManifest) =>
    m.extension
      ? added.includes(m.key)
        ? 'added'
        : 'extension'
      : m.scope === 'app'
        ? 'product'
        : 'buffcore';
  const listed = modules.map((m) => ({
    key: m.key,
    description: m.description,
    // An extension (`ape add`), or a package a cloud added from outside the repository.
    owner: ownerOf(m),
    ...(m.extension
      ? {
          extension: {
            reads: m.extension.reads,
            hosts: m.extension.hosts,
            ...(m.extension.uploads?.length ? { uploads: m.extension.uploads } : {}),
            ...(m.extension.offers?.length ? { offers: m.extension.offers } : {}),
          },
        }
      : {}),
    file: sources?.modules[m.key] ?? null,
    routes: (m.routes ?? []).map(({ route: r }) => ({
      method: r.method,
      path: r.path,
      access: r.roles ? `roles: ${r.roles.join(', ')}` : (r.access ?? 'signed-in'),
      // Its key, `<package>.<name>`, names it at every door (an app with an unnamed one won't start).
      ...(r.name ? { key: `${m.key}.${r.name}`, name: r.name } : {}),
      ...(r.action ? { action: r.action } : {}),
      ...(r.mcp ? { mcp: true } : {}),
      ...(r.flow === true ? { flow: true } : {}),
      ...(r.carries?.length ? { carries: r.carries } : {}),
      ...(r.audit ? { audit: r.audit } : {}),
      ...(r.description ? { description: r.description } : {}),
    })),
    // With those it derives from its settings, once the app starts.
    events: keys(moduleEvents.get(m.key) ?? m.events),
    purposes: (m.purposes ?? []).map((p) => ({ key: p.key, class: p.class, kind: p.kind })),
    tables: (m.entities ?? []).map(
      (e) => (e as { meta?: { tableName?: string } }).meta?.tableName ?? '?',
    ),
    jobs: (m.jobs ?? []).map((j) => ({
      name: j.name,
      ...(j.every ? { every: j.every } : {}),
      ...(j.on ? { on: j.on } : {}),
    })),
    hooks: keys(m.hooks),
    contributes: contributesOf(m),
    switches: keys(m.switches),
    settings: keys(m.settings?.shape),
    roles: [...new Set((m.routes ?? []).flatMap(({ route }) => route.roles ?? []))],
    seeds: keys(m.seeds),
  }));
  return {
    product: {
      name: product.name,
      buffcore: product.buffcore,
      platforms: product.platforms,
      locales: product.locales,
      features: product.features,
    },
    modules: listed,
    roles: rolesOf(listed, sources),
    screens: sources?.screens ?? { app: [], admin: [] },
    // What runs: the API and the declared processes, sized (`ape services`).
    services: servicesOf(product),
    ...start,
  };
}

/** Every role: the core Owner (identity's), the product's, and any a route names. */
function rolesOf(modules: { key: string; roles: string[] }[], sources?: Sources) {
  const declared = sources?.roles ?? [];
  const names = new Set(['owner', ...declared, ...modules.flatMap((m) => m.roles)]);
  return [...names].map((name) => ({
    name,
    file:
      name === 'owner'
        ? (sources?.modules.identity ?? null)
        : declared.includes(name)
          ? (sources?.composition ?? null)
          : null,
    modules: modules.filter((m) => m.roles.includes(name)).map((m) => m.key),
  }));
}

export type Inventory = ReturnType<typeof inventory>;

/** Read where each module, role and screen is defined; extensions in their packages. */
export async function locate(
  root: string,
  grants?: Readonly<Record<string, { package: string }>>,
): Promise<Sources> {
  const repo = repoRootOf(root);
  const dirs = [
    join(root, 'src'),
    join(root, 'apps', 'api', 'src'),
    buffcoreModulesDir(root),
    ...extensionDirs(root, grants),
  ];
  const found = await moduleFiles(dirs.filter((d): d is string => Boolean(d)));
  const entry = compositionFile(root);
  return {
    modules: Object.fromEntries([...found].map(([key, file]) => [key, relPath(repo, file)])),
    composition: entry ? relPath(repo, entry) : null,
    roles: entry ? declaredRoles(await readFile(entry, 'utf8')) : [],
    screens: { app: await appScreens(root, repo), admin: await adminScreens(root, repo) },
  };
}

/** The inventory of the product at `root`, with where everything is defined. */
export async function loadInventory(root = findRoot()): Promise<Inventory> {
  const composition = await loadComposition(root);
  return inventory(composition, await locate(root, composition.product.extensions));
}

export async function printManifest(options: { json?: boolean }): Promise<void> {
  const inv = await loadInventory();
  if (options.json) {
    console.log(JSON.stringify(inv, null, 2));
    return;
  }
  const p = inv.product;
  console.log(
    `${p.name} on BuffCore ${p.buffcore} · ${p.platforms.join(', ')} · ${p.locales.join(', ')}`,
  );
  console.log(`Features on: ${p.features.join(', ') || 'core only'}\n`);
  if (inv.problem) console.log(`The app won't start: ${inv.problem}\n`);
  for (const m of inv.modules) printModule(m);
  for (const line of skippedLines(inv)) console.log(line);
  const roles = inv.roles.map((r) => (r.file ? `${r.name} (${r.file})` : r.name));
  console.log(`Roles: ${roles.join(', ')}\n`);
  for (const s of inv.screens.app) console.log(`App screen    ${s.route}  ${s.file}`);
  for (const s of inv.screens.admin)
    console.log(`Admin screen  ${s.path}  ${s.screen} in ${s.file}`);
  console.log('\nServices (ape services):');
  for (const line of serviceLines(inv.services)) console.log(`  ${line}`.trimEnd());
}

function printModule(m: Inventory['modules'][number]): void {
  console.log(`■ ${m.key} (${m.owner}): ${m.description}`);
  if (m.file) console.log(`    defined in ${m.file}`);
  if (m.extension) {
    const { reads, hosts, offers } = m.extension;
    console.log(
      `    reads ${reads.join(', ') || 'nothing sensitive'} · calls ${hosts.join(', ') || 'no host'}`,
    );
    if (offers?.length) console.log(`    offers to extensions: ${offers.join(', ')}`);
  }
  for (const r of m.routes) {
    const marks = [
      r.access,
      r.key ?? '',
      r.action ? `action ${r.action.risk}${r.action.alwaysHuman ? ', always human' : ''}` : '',
      r.mcp ? 'offered to machines' : '',
      r.flow ? 'flow: true' : '',
      r.carries?.length ? `carries ${r.carries.join(', ')}` : '',
      r.audit ?? '',
    ]
      .filter(Boolean)
      .join(' · ');
    console.log(`    ${r.method.padEnd(6)} ${r.path}  [${marks}]`);
  }
  const lists: [string, string[]][] = [
    ['events', m.events],
    ['AI', m.purposes.map((x) => `${x.key} (${x.class}, ${x.kind})`)],
    [
      'jobs',
      m.jobs.map((j) =>
        j.every ? `${j.name} (${j.every})` : j.on ? `${j.name} (on ${j.on})` : j.name,
      ),
    ],
    ['hooks', m.hooks],
    ['contributes', m.contributes.map((c) => `${c.to} (${c.keys.join(', ')})`)],
    ['switches', m.switches],
    ['settings', m.settings],
    ['seeds', m.seeds],
  ];
  for (const [label, items] of lists)
    if (items.length) console.log(`    ${label}: ${items.join(', ')}`);
  console.log('');
}

/** Contributions and settings for packages that aren't composed: left out, which is no error. */
export function skippedLines(inv: Pick<Inventory, 'skipped' | 'unusedSettings'>): string[] {
  const lines = inv.skipped.map(
    (s) => `Skipped: ${s.from} → ${s.to} (${s.keys.join(', ')}): its package isn't composed`,
  );
  if (inv.unusedSettings.length) {
    lines.push(`Unused settings (not composed): ${inv.unusedSettings.join(', ')}`);
  }
  return lines.length ? [...lines, ''] : [];
}
