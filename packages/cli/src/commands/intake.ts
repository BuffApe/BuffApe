import { isAppError } from '@buffcore/server';
import type { Command } from 'commander';
import { findRoot, openApp } from '../project.ts';
import { printIntakeWarnings, t } from './intake-text.ts';

interface IntakeDeps {
  root?: string;
  open?: typeof openApp;
  log?: (line: string) => void;
  warn?: (line: string) => void;
}

/** Read only, and always successful for deploy: an unavailable check is a warning too. */
export async function intakeOrphans(deps: IntakeDeps = {}, json = false): Promise<void> {
  try {
    const { listOrphanIntakeKeys } = await import('@buffcore/modules/connect');
    const app = await (deps.open ?? openApp)(deps.root ?? findRoot());
    let rows: Awaited<ReturnType<typeof listOrphanIntakeKeys>>;
    try {
      rows = await listOrphanIntakeKeys(app.ctx());
    } finally {
      await app.close();
    }
    if (json) (deps.log ?? console.log)(JSON.stringify({ intakeOrphans: rows }));
    else printIntakeWarnings(rows, deps.log ?? console.log);
  } catch {
    if (json) (deps.log ?? console.log)(JSON.stringify({ intakeOrphans: null }));
    else (deps.warn ?? console.error)(t('intake.unavailable'));
  }
}

/** The same removal action as development, opened where the release's database lives. */
export async function intakeRevoke(extension: string, deps: IntakeDeps = {}): Promise<void> {
  const { revokeOrphanIntakeKeys } = await import('@buffcore/modules/connect');
  const app = await (deps.open ?? openApp)(deps.root ?? findRoot());
  try {
    const count = await revokeOrphanIntakeKeys(app.ctx(), extension);
    (deps.log ?? console.log)(
      t('intake.revoked', {
        extension,
        count: new Intl.NumberFormat().format(count),
      }),
    );
  } catch (error) {
    if (isAppError(error) && error.code === 'conflict')
      throw new Error(t('intake.installed', { extension }));
    if (isAppError(error) && error.code === 'not_found')
      throw new Error(t('intake.unknown', { extension }));
    throw error;
  } finally {
    await app.close();
  }
}

export function addIntakeCommands(program: Command): void {
  const intake = program.command('intake').description(t('intake.description'));
  intake
    .command('orphans')
    .description(t('intake.orphans'))
    .option('--json', t('intake.json'))
    .action((options: { json?: boolean }) => intakeOrphans({}, Boolean(options.json)));
  intake
    .command('revoke <extension>')
    .description(t('intake.revoke'))
    .action((extension: string) => intakeRevoke(extension));
}
