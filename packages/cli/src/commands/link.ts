import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { en } from './link.en.ts';
import { es } from './link.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const t = (key: string) =>
  messages.t(
    matchLocale(
      (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
        .replace('_', '-')
        .split('.')[0],
      messages.locales,
    ),
    key,
  );

/** The product's repository root: the folder with pnpm-workspace.yaml or the nearest package.json. */
export function repoRoot(from = process.cwd()): string {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(from);
    dir = parent;
  }
}

/** The sibling BuffCore checkout: APE_BUFFCORE_PATH, or ../BuffCore. */
function buffcorePath(root: string): string {
  const path = resolve(process.env.APE_BUFFCORE_PATH ?? join(root, '..', 'BuffCore'));
  if (!isBuffcoreCheckout(path)) {
    throw new Error(`No BuffCore checkout at ${path}. Set APE_BUFFCORE_PATH.`);
  }
  return path;
}

/** The checkout marker used by both `ape link` and the studio's linked-package reader. */
export function isBuffcoreCheckout(path: string): boolean {
  return existsSync(join(path, 'packages', 'server', 'package.json'));
}

async function readJson(file: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
}

function install(root: string): void {
  const result = spawnSync('pnpm install', { cwd: root, stdio: 'inherit', shell: true });
  if (result.status !== 0) throw new Error('pnpm install failed');
}

/**
 * `ape link`: point every `@buffcore/*` package at the sibling BuffCore source (pnpm overrides with
 * `link:`), so a BuffCore change shows up in the product at once. Never commit this state.
 */
export async function link(): Promise<void> {
  const root = repoRoot();
  const buffcore = buffcorePath(root);
  const overrides: Record<string, string> = {};
  for (const dir of await readdir(join(buffcore, 'packages'))) {
    const pkg = join(buffcore, 'packages', dir, 'package.json');
    if (!existsSync(pkg)) continue;
    const name = (await readJson(pkg)).name as string;
    if (name?.startsWith('@buffcore/'))
      overrides[name] =
        `link:${relative(root, join(buffcore, 'packages', dir)).replaceAll('\\', '/')}`;
  }
  const file = join(root, 'package.json');
  const json = await readJson(file);
  const pnpm = (json.pnpm ?? {}) as Record<string, unknown>;
  json.pnpm = {
    ...pnpm,
    overrides: { ...((pnpm.overrides as Record<string, string>) ?? {}), ...overrides },
  };
  await writeFile(file, `${JSON.stringify(json, null, 2)}\n`);
  install(root);
  console.log(
    `Linked ${Object.keys(overrides).length} BuffCore packages from ${buffcore}. Commit with APE_ALLOW_LINKED=1 until BuffCore is published; after that, run ape unlink first.`,
  );
  console.log(t('link.separateCheckout'));
}

/** `ape unlink`: remove the links and go back to the pinned release. */
export async function unlink(): Promise<void> {
  const root = repoRoot();
  const file = join(root, 'package.json');
  const json = await readJson(file);
  const pnpm = (json.pnpm ?? {}) as Record<string, unknown>;
  const overrides = Object.fromEntries(
    Object.entries((pnpm.overrides as Record<string, string>) ?? {}).filter(
      ([name]) => !name.startsWith('@buffcore/'),
    ),
  );
  if (Object.keys(overrides).length) pnpm.overrides = overrides;
  else delete pnpm.overrides;
  if (Object.keys(pnpm).length) json.pnpm = pnpm;
  else delete json.pnpm;
  await writeFile(file, `${JSON.stringify(json, null, 2)}\n`);
  install(root);
  console.log('Unlinked: using the pinned BuffCore release.');
}

/** True when the product's package.json links BuffCore (the pre-commit check refuses this). */
export async function isLinked(root = repoRoot()): Promise<boolean> {
  const pnpm = ((await readJson(join(root, 'package.json'))).pnpm ?? {}) as {
    overrides?: Record<string, string>;
  };
  return Object.entries(pnpm.overrides ?? {}).some(
    ([name, spec]) => name.startsWith('@buffcore/') && spec.startsWith('link:'),
  );
}
