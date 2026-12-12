// `ape publish check`: the check a deploy runs over published content before the new release
// takes traffic (contract 1 of the Content plan). It only reads: every published and draft record
// against this release's blocks and fields, refusing (exit 2) with each broken record named. It is
// the publish extension's own function, found through its `publish.release` entry, so the CLI
// needs no dependency on it; a product without publish has nothing to check.
import type { DeployCheckFailure, DeployCheckResult } from '@buffcore/contracts/content';
import { createI18n } from '@buffcore/i18n';
import type { App, Ctx } from '@buffcore/server';
import type { Command } from 'commander';
import { findRoot, openApp } from '../project.ts';
import { en } from './publish-check.en.ts';
import { es } from './publish-check.es.ts';

/** The exit code of a refusal, so a deploy tells it from a check that couldn't run (1). */
export const PUBLISH_REFUSED = 2;

/** How many failing records a person is shown; `--json` carries the contract's full list. */
const SHOWN = 50;

/** Publish's entry in `publish.release` (`packages/publish/src/check/index.ts`). */
interface ReleaseChecks {
  check(ctx: Ctx, options: { release: string; acceptNewer?: boolean }): Promise<DeployCheckResult>;
}

const translator = createI18n({ catalogs: [{ en, es }] });
const locale = () => new Intl.NumberFormat().resolvedOptions().locale;
const t = (key: string, values?: { [key: string]: unknown }) => translator.t(locale(), key, values);

export interface PublishDeps {
  root?: string;
  open?: (root: string) => Promise<App>;
  log?: (line: string) => void;
  warn?: (line: string) => void;
}

const problemsOf = (failure: DeployCheckFailure) =>
  [
    ...(failure.unknownKind ? [`unknown_kind ${failure.kind}`] : []),
    ...failure.problems.map((p) => `${p.problem} ${p.type}@${p.version} #${p.index}`),
    ...failure.fieldIssues.map((issue) => `${issue.path || 'content'}: ${issue.message}`),
  ].join('; ');

/** One line per record (at most `SHOWN`), and how many more there are. */
function lines(failures: readonly DeployCheckFailure[], total: number, say: (l: string) => void) {
  for (const failure of failures.slice(0, SHOWN))
    say(
      t('publish.failure', {
        ...failure,
        path: failure.path ?? '-',
        problems: problemsOf(failure),
      }),
    );
  const more = total - Math.min(failures.length, SHOWN);
  if (more > 0) say(t('publish.more', { count: more }));
}

/**
 * `ape publish check [--accept-newer-content] [--json]`: exits 2 naming each broken record, told
 * apart: saved by a newer release (which the owner may accept, to go back) or not upgradable by
 * this release (fix the upgrade). Writes nothing, ever.
 */
export async function publishCheck(
  options: { json?: boolean; acceptNewerContent?: boolean },
  deps: PublishDeps = {},
): Promise<void> {
  const log = deps.log ?? console.log;
  const warn = deps.warn ?? console.error;
  const app = await (deps.open ?? openApp)(deps.root ?? findRoot());
  try {
    const checks = app.composition.registries.get('publish.release')?.get('publish') as
      | ReleaseChecks
      | undefined;
    if (!checks) return log(t('publish.none'));
    const release = app.env.APE_RELEASE;
    const acceptNewer = Boolean(options.acceptNewerContent);
    const result = await checks.check(app.ctx(), { release, acceptNewer });
    if (!result.passed) process.exitCode = PUBLISH_REFUSED;
    if (options.json) return log(JSON.stringify(result));
    if (result.warned) {
      warn(t('publish.accepted', { count: result.warned, release }));
      lines(result.warnings, result.warned, warn);
    }
    if (result.passed) return log(t('publish.passed', { ...result }));
    const newer = result.failures.filter((f) => f.newer);
    const broken = result.failures.filter((f) => !f.newer);
    if (newer.length) {
      warn(t('publish.newer', { count: newer.length, release }));
      lines(newer, newer.length, warn);
      warn(t('publish.newerFix'));
    }
    if (broken.length) {
      warn(t('publish.refused', { count: broken.length, release }));
      lines(broken, broken.length, warn);
      warn(t('publish.fix'));
    }
    if (result.failing > result.failures.length)
      warn(t('publish.more', { count: result.failing - result.failures.length }));
  } finally {
    await app.close();
  }
}

export function addPublishCommands(program: Command): void {
  program
    .command('publish')
    .description(t('publish.description'))
    .command('check')
    .description(t('publish.check'))
    .option('--json', t('publish.json'))
    .option('--accept-newer-content', t('publish.acceptNewer'))
    .action((options: { json?: boolean; acceptNewerContent?: boolean }) => publishCheck(options));
}
