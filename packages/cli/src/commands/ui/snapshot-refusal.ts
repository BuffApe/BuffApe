import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { commandT as t } from './commands.ts';
import { snapshotFailure } from './snapshot-problems.ts';

export class SnapshotBusy extends Error {
  readonly diagnostics: SafeDiagnostics;
  constructor(options?: ErrorOptions) {
    super(t('ui.snapshot.lock.failed'), options);
    this.diagnostics = snapshotFailure('', [], { sentence: 'ui.snapshot.lock.failed' });
  }
}
