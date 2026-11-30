import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stripVTControlCharacters } from 'node:util';
import { type MigrationClash, revertModule } from '@buffcore/db';
import { createI18n, matchLocale } from '@buffcore/i18n';
import type { ModuleManifest } from '@buffcore/server';
import { openApp } from '../../project.ts';
import { refuseWhileDev } from '../stop.ts';
import type { FetchCatalog } from './catalog-cache.ts';
import { en as installEn } from './install.en.ts';
import { es as installEs } from './install.es.ts';
import { en } from './steps.en.ts';

const translator = createI18n({
  catalogs: [
    { en: installEn, es: installEs },
    {
      en,
      es: {
        'extension.flag': 'No hay nadie para responder: usa {flag} para ejecutar sin terminal.',
        'extension.confirm': '{question} (s/N) ',
        'extension.keepsFiles': 'conserva archivos: {kinds}',
        'extension.uploadKinds': '{package}: uploads es una lista de tipos de archivo.',
        'extension.check.command': 'Comprueba los permisos de las extensiones instaladas',
        'extension.check.ok':
          '{count, plural, one {# extensión instalada tiene sus permisos} other {# extensiones instaladas tienen sus permisos}}.',
      },
    },
  ],
});
export const t = (key: string, values?: Record<string, unknown>) =>
  translator.t(new Intl.NumberFormat().resolvedOptions().locale, key, values);

export function migrationClashMessage({ id, first, second, renameSql }: MigrationClash): string {
  const lang = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG;
  const locale = matchLocale(
    lang?.replace('_', '-').split('.')[0] ?? new Intl.NumberFormat().resolvedOptions().locale,
    translator.locales,
  );
  const clash = translator.t(locale, 'extension.migrate.clash', { id, first, second });
  return renameSql
    ? `${clash} ${translator.t(locale, 'extension.migrate.rename', { sql: renameSql })}`
    : clash;
}

/** Refuse before opening input; the CLI preserves this usage error's exit code. */
export function requireTerminal(flag: string, interactive = Boolean(process.stdin.isTTY)): void {
  if (!interactive) throw Object.assign(new Error(t('extension.flag', { flag })), { exitCode: 2 });
}

/** What `ape add` and `ape remove` do outside their own files: injected, so tests run none of it. */
export interface Steps {
  /** `pnpm install` in the repository. */
  install(repo: string): void;
  /** A yes or no from the person at the terminal. */
  ask(question: string): Promise<boolean>;
  /** `ape migrate` on the development database. */
  migrate(root: string): Promise<void>;
  /**
   * A package's tables the development database holds; with `drop`, first reverted by its own
   * down migrations (`reverted`, newest first). Once none remain, revoke its intake keys.
   */
  tables(
    root: string,
    key: string,
    drop: boolean,
    owner?: string,
  ): Promise<{ held: string[]; reverted: string[] }>;
  log(line: string): void;
  /** Throw while this checkout's `ape dev` runs (`commands/stop.ts`). */
  refuseWhileDev(root: string, what: string): void;
  /** A person is at the terminal to answer. */
  interactive: boolean;
  /** The signed catalog's text from its host; plain HTTPS when unset (`catalog-cache.ts`). */
  fetchCatalog?: FetchCatalog;
}

/** An entity's table, as the start check names it. */
export const tableOf = (entity: unknown) => {
  const meta = (entity as { meta?: { tableName?: string; className?: string } }).meta;
  return meta?.tableName ?? meta?.className ?? '?';
};

async function tables(root: string, key: string, drop: boolean, owner?: string) {
  const app = await openApp(root);
  try {
    if (owner && app.composition.extensions.get(key)?.package !== owner)
      throw new Error(t('extension.remove.missing', { key, owner }));
    const em = app.orm.em.fork();
    const set = app.migrationSets().find((s) => s.module === key);
    const reverted = drop && set ? await revertModule(em, set) : [];
    const held: string[] = [];
    for (const table of (app.composition.byKey.get(key)?.entities ?? []).map(tableOf)) {
      const [row] = await em.execute<{ t: string | null }[]>('select to_regclass(?)::text as t', [
        table,
      ]);
      if (row?.t) held.push(table);
    }
    if (!held.length) {
      // Loaded when needed: commands that only create or own a product never load connect.
      const { revokeExtensionIntakeKeys } = await import('@buffcore/modules/connect');
      await revokeExtensionIntakeKeys(app.ctx(), key);
    }
    return { held, reverted };
  } finally {
    await app.close();
  }
}

/**
 * Keep the synchronous step shared with remove, while a child streams and captures pnpm's output.
 * Add and remove change package.json, so the lockfile must change too, also where CI is set and pnpm
 * would otherwise refuse (frozen lockfile).
 */
const INSTALL = `
  const { spawn } = require('node:child_process');
  const { writeSync } = require('node:fs');
  const child = spawn('pnpm install --no-frozen-lockfile', { shell: true, stdio: ['inherit', 'pipe', 'pipe'] });
  let tail = Buffer.alloc(0);
  const keep = (chunk) => { tail = Buffer.concat([tail, Buffer.from(chunk)]).subarray(-65536); };
  for (const [source, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    source.pipe(target, { end: false });
    source.on('data', keep);
  }
  child.on('error', (error) => keep(error.message));
  child.on('close', (code) => { writeSync(3, tail); process.exitCode = code ?? 1; });
`;

/** pnpm's own error line, otherwise its last nonempty line, safe for a short terminal message. */
export function installReason(output: string): string {
  const lines = stripVTControlCharacters(output)
    .split(/[\r\n]+/)
    .map((line) => line.replace(/[\p{Cc}\p{Cf}]/gu, '').trim())
    .filter(Boolean);
  return (
    lines.find((line) => line.includes('ERR_PNPM_')) ??
    lines.at(-1) ??
    t('extension.install.output')
  ).slice(0, 300);
}

/** Preserve the reason separately so add can name the package without repeating the failure. */
export class InstallError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(t('extension.install.failed', { reason }));
    this.reason = reason;
  }
}

export async function migrateAfterEdit(root: string, steps: Steps, migrate?: boolean) {
  if (migrate === false) return steps.log(t('extension.migrate.skipped'));
  await steps.migrate(root);
}

export const realSteps: Steps = {
  refuseWhileDev,
  install(repo) {
    const result = spawnSync(process.execPath, ['--input-type=commonjs', '-e', INSTALL], {
      cwd: repo,
      stdio: ['inherit', 'inherit', 'inherit', 'pipe'],
    });
    if (result.status !== 0)
      throw new InstallError(
        installReason(result.output[3]?.toString() || result.error?.message || ''),
      );
  },
  async ask(question) {
    requireTerminal('--yes');
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return /^(y(es)?|s[ií]?)$/i.test(
        (await terminal.question(t('extension.confirm', { question }))).trim(),
      );
    } finally {
      terminal.close();
    }
  },
  async migrate(root) {
    // Compatibility and the table check can have loaded the old list into Node's module cache.
    const result = spawnSync(process.execPath, [process.argv[1] as string, 'migrate'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['inherit', 'inherit', 'pipe'],
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr.trim() || t('extension.migrate.failed'));
    if (result.stderr) process.stderr.write(result.stderr);
  },
  tables,
  log: (line) => console.log(line),
  interactive: Boolean(process.stdin.isTTY),
};

/**
 * What an extension asks for and adds, in plain lines, before the person grants it: what it
 * holds, the hosts it calls, each place it sends people's data to (host, who runs it, which
 * fields), what it adds, and its licence (its package.json's `license`).
 */
export function describeAsk(
  name: string,
  m: ModuleManifest,
  surfaces: string[],
  license?: string,
): string[] {
  const reads = m.extension?.reads ?? [];
  const hosts = m.extension?.hosts ?? [];
  const uploads = m.extension?.uploads ?? [];
  const places = (m.extension?.places ?? []).map(
    (p) => `    ${p.host}, run by ${p.who}: ${p.fields.join(', ')}`,
  );
  const routes = (m.routes ?? []).map(({ route }) => `${route.method} ${route.path}`);
  const tables = (m.entities ?? []).map(tableOf);
  return [
    `${m.key} (${name}): ${m.description}`,
    'It asks to:',
    `  hold or receive: ${reads.length ? reads.join(', ') : 'nothing sensitive'}`,
    `  call: ${hosts.length ? hosts.join(', ') : 'no outside host'}`,
    ...(uploads.length ? [`  ${t('extension.keepsFiles', { kinds: uploads.join(', ') })}`] : []),
    ...(places.length
      ? ["  send people's data to:", ...places]
      : ["  send people's data to: no place outside the product"]),
    'It adds:',
    ...(tables.length ? [`  tables: ${tables.join(', ')}`] : []),
    ...(routes.length ? [`  routes: ${routes.join(', ')}`] : []),
    ...(surfaces.length ? [`  screens: ${surfaces.join(', ')}`] : []),
    `Its licence: ${license ?? 'none named in its package.json'}`,
  ];
}

const SOURCE = /\.(ts|tsx|js|mjs)$/;

/** Whether a surface's code reads its generated list (`./extensions.gen.ts`). */
export async function readsGenerated(surface: string): Promise<boolean> {
  const src = join(surface, 'src');
  if (!existsSync(src)) return false;
  for (const file of await readdir(src, { recursive: true, encoding: 'utf8' })) {
    if (!SOURCE.test(file) || file.includes('node_modules') || file.endsWith('.gen.ts')) continue;
    if ((await readFile(join(src, file), 'utf8')).includes('extensions.gen')) return true;
  }
  return false;
}
