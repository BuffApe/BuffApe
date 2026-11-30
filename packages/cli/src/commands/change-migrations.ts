import { posix } from 'node:path';
import { checkDeclaredMigrations, MigrationNumberClash } from '@buffcore/db';
import { t } from './change-merge.en.ts';
import type { MergeGit } from './change-merge.ts';
import { declaredModuleKeys } from './inventory-files.ts';
import { MAIN_REF, mainCommit } from './main-ref.ts';
import { hostGit, localGitEnv } from './safe-git.ts';

const numbered = /^(?:(.*?)\/)?migrations\/(?:[^/]+\/)*(\d{4,}-[a-z0-9][a-z0-9-]*)\.ts$/;
const migrationPaths = ':(top,glob)**/migrations/**/[0-9]*.ts';

const readGit: MergeGit = (cwd, args, maxBuffer) =>
  hostGit(cwd, args, { maxBuffer, env: localGitEnv });

function migrationFiles(paths: readonly string[]) {
  return paths.flatMap((path) => {
    const match = numbered.exec(path);
    return match?.[2] ? [{ dir: match[1] ?? '.', name: match[2] }] : [];
  });
}

/** A package can have a different name and folder from the module key in its server source. */
async function packageModules(root: string, ref: string, dirs: readonly string[], git: MergeGit) {
  const found = new Map<string, Set<string>>();
  if (!dirs.length) return found;
  const matches = await git(root, [
    'grep',
    '--no-textconv',
    '-l',
    '-z',
    '-F',
    '-e',
    'defineExtension(',
    '-e',
    'defineModule(',
    ref,
    '--',
    ...dirs.map((dir) => (dir === '.' ? '.' : `:(top,literal)${dir}`)),
  ]).catch((error: { code?: number }) => {
    if (error.code === 1) return '';
    throw error;
  });
  for (const entry of matches.split('\0')) {
    const path = entry.slice(ref.length + 1);
    const dir = posix.dirname(path);
    if (
      !dirs.includes(dir) ||
      !/\.(ts|tsx|js|mjs|jsx)$/.test(path) ||
      /\.(test|d)\.[a-z]+$/.test(path)
    )
      continue;
    const source = await git(root, ['cat-file', 'blob', entry]);
    const keys = found.get(dir) ?? new Set<string>();
    for (const key of declaredModuleKeys(source)) keys.add(key);
    found.set(dir, keys);
  }
  return found;
}

function moduleKey(dir: string) {
  return /(?:^|\/)modules\/(?:(?:src)\/)?([a-z][a-z0-9-]*)$/.exec(dir)?.[1];
}

async function migrationSets(root: string, ref: string, paths: readonly string[], git: MergeGit) {
  const files = migrationFiles(paths);
  const dirs = [...new Set(files.map((file) => file.dir).filter((dir) => !moduleKey(dir)))];
  const packages = await packageModules(root, ref, dirs, git);
  const sets = new Map<string, Set<string>>();
  for (const { dir, name } of files) {
    const key = moduleKey(dir);
    for (const module of key ? [key] : (packages.get(dir) ?? [])) {
      const names = sets.get(module) ?? new Set<string>();
      names.add(name);
      sets.set(module, names);
    }
  }
  return [...sets].map(([module, names]) => ({
    module,
    migrations: [...names].map((name) => ({ name })),
  }));
}

function clashOf(branch: Awaited<ReturnType<typeof migrationSets>>, main: typeof branch) {
  try {
    checkDeclaredMigrations(branch, main);
  } catch (error) {
    if (error instanceof MigrationNumberClash) return t('change.merge.migration', { id: error.id });
    throw error;
  }
}

/** Only committed additions count. Ordinary changes need no shared history to check. */
export async function migrationClash(root: string, main: string, tip: string, git = readGit) {
  if (main === tip) return;
  const top = (await git(root, ['rev-parse', '--show-toplevel'])).trim();
  const setsAt = async (ref: string) =>
    migrationSets(
      top,
      ref,
      (await git(top, ['ls-tree', '-r', '-z', '--name-only', ref])).split('\0'),
      git,
    );
  const [branch, baseline] = await Promise.all([setsAt(tip), setsAt(main)]);
  if (!clashOf(branch, baseline)) return;

  const base = await git(top, ['merge-base', main, tip]).catch((error: { code?: number }) => {
    if (error.code === 1) return '';
    throw error;
  });
  if (!base) return t('change.merge.migrationHistory');
  const added = (
    await git(top, [
      'diff',
      '--no-relative',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--name-status',
      '--diff-filter=A',
      '-z',
      base.trim(),
      tip,
      '--',
      migrationPaths,
    ])
  )
    .split('\0')
    .filter((_field, i) => i % 2 === 1);
  return clashOf(await migrationSets(top, tip, added, git), baseline);
}

/** A new checkout with no main commit can still run its own checks. */
export async function currentMigrationClash(root: string) {
  const tip = await readGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(
    (error: { code?: number }) => {
      if (error.code === 1 || error.code === 128) return '';
      throw error;
    },
  );
  if (!tip) return;
  const main = await mainCommit(root, readGit).catch(async (error) => {
    try {
      await readGit(root, ['show-ref', '--exists', MAIN_REF]);
    } catch (missing) {
      if ((missing as { code?: number }).code === 2) return '';
    }
    throw error;
  });
  if (main) return migrationClash(root, main, tip.trim());
}
