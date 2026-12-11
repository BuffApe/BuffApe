import { spawnSync } from 'node:child_process';
import { createI18n } from '@buffcore/i18n';
import type { Command } from 'commander';
import { findRoot } from '../project.ts';
import { en } from './change-trailers.en.ts';
import { safeGit } from './git-safety.ts';
import { printJson } from './json.ts';

const es: typeof en = {
  'change.branch.unknown':
    'No se puede determinar qué rama comprobar: HEAD separado en CI necesita GITHUB_HEAD_REF o GITHUB_REF_NAME.',
  'change.branch.none': 'Nada que comprobar: esta no es una rama de cambio.',
  'change.trailers.description':
    'Comprueba Change y Task en cada commit que no sea una fusión del rango',
  'change.trailers.json':
    'resultado en JSON; salida 0 correcto, 1 trailers inválidos, 2 no se pudo ejecutar',
  'change.trailers.git': 'No se pudo ejecutar git {command}: {detail}',
  'change.trailers.range': 'Rango de commits inválido: {range}',
  'change.trailers.missing': '{commit}: termina el mensaje con Change: {id} y Task: <tarea breve>.',
  'change.trailers.id': 'C-<número>',
  'change.trailers.passed': 'Trailers de commits correctos: {range}.',
  'change.trailers.noBase':
    'No hay una rama main con la que comparar: no existe ni origin/main ni main. Indica un rango: pnpm ape change trailers <base>..HEAD.',
};
export const t = createI18n({ catalogs: [{ en, es }] }).forLocale('en');

function git(root: string, args: string[]): string {
  const git = safeGit(root, args);
  const run = spawnSync(git.file, git.args, { ...git.options, encoding: 'utf8' });
  if (run.status !== 0)
    throw new Error(
      t('change.trailers.git', {
        command: args[0],
        detail: run.error?.message ?? run.stderr.trim(),
      }),
    );
  return run.stdout.trim();
}

const known = (root: string, ref: string) => {
  const git = safeGit(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  return spawnSync(git.file, git.args, git.options).status === 0;
};

/** The range when none is given: since origin/main, else since main (a product without a remote). */
export function defaultRange(root: string): string {
  const base = ['origin/main', 'main'].find((ref) => known(root, ref));
  if (!base) throw Object.assign(new Error(t('change.trailers.noBase')), { exitCode: 2 });
  return `${base}..HEAD`;
}

/** The hook's branch pattern; GitHub supplies the branch for a detached CI checkout. */
export function branchChange(root: string): string | undefined {
  const branch =
    git(root, ['branch', '--show-current']) ||
    process.env.GITHUB_HEAD_REF ||
    process.env.GITHUB_REF_NAME;
  if (!branch && process.env.CI)
    throw Object.assign(new Error(t('change.branch.unknown')), { exitCode: 2 });
  return /^change\/(C-\d+)/.exec(branch ?? '')?.[1];
}

/** Check a range even on main (deploy); `id` also pins Change to the current change branch. */
export function trailerResult(root: string, range: string, id?: string) {
  if (!range || range.startsWith('-')) throw new Error(t('change.trailers.range', { range }));
  const records = git(root, [
    'log',
    '--no-merges',
    '--format=%H%x00%(trailers:only,unfold)%x00',
    range,
    '--',
  ]).split('\0');
  const problems: { commit: string; message: string }[] = [];
  for (let at = 0; at + 1 < records.length; at += 2) {
    const commit = records[at]?.trim() as string;
    const trailers = (records[at + 1] ?? '').split('\n');
    const change = id
      ? trailers.includes(`Change: ${id}`)
      : trailers.some((s) => /^Change: C-\d+$/.test(s));
    if (!change || !trailers.some((s) => /^Task: [^ ]/.test(s)))
      problems.push({
        commit,
        message: t('change.trailers.missing', { commit, id: id ?? t('change.trailers.id') }),
      });
  }
  return { ok: problems.length === 0, range, problems };
}

/**
 * The branch a merge brought in: its subject before the last " into " (a pull request's title may
 * hold " into " too; a branch name never holds a space).
 */
export function mergeSource(subject: string): string {
  const at = subject.lastIndexOf(' into ');
  return at < 0 ? subject : subject.slice(0, at);
}

/** Git retains merged branch names in merge messages, even after the branch is deleted. */
export function mergedTrailerResult(root: string, range: string) {
  const records = git(root, [
    'log',
    '--first-parent',
    '--merges',
    '--format=%P%x00%s%x00',
    range,
    '--',
  ]).split('\0');
  const problems: ReturnType<typeof trailerResult>['problems'] = [];
  for (let at = 0; at + 1 < records.length; at += 2) {
    const source = mergeSource(records[at + 1] ?? '');
    const id = /\bchange\/(C-\d+)/.exec(source)?.[1];
    if (!id) continue;
    const [first, second] = (records[at]?.trim() ?? '').split(' ');
    problems.push(...trailerResult(root, `${first}..${second}`, id).problems);
  }
  return { ok: problems.length === 0, range, problems };
}

export function addTrailersCommand(command: Command): void {
  command
    .command('trailers [range]')
    .description(t('change.trailers.description'))
    .option('--json', t('change.trailers.json'))
    .action(async (given: string | undefined, _options: unknown, command: Command) => {
      const { json } = command.optsWithGlobals<{ json?: boolean }>();
      const work = async () => {
        const root = findRoot();
        const id = branchChange(root);
        if (!id) return { ok: true, message: t('change.branch.none') };
        return trailerResult(root, given ?? defaultRange(root), id);
      };
      if (json) return printJson(work);
      const result = await work();
      console.log(
        'problems' in result
          ? result.problems.map((p) => p.message).join('\n') ||
              t('change.trailers.passed', { range: result.range })
          : result.message,
      );
      process.exitCode = result.ok ? 0 : 1;
    });
}
