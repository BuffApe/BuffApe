import { createI18n } from '@buffcore/i18n';
import { es } from './command-environment.es.ts';

export const en = {
  'checks.environment.fileAccess':
    "Checks have your own file access. This development computer's .env must contain only development and sandbox values, never production secrets.",
  'checks.environment.withoutSettings': "Checks ran without the product's settings.",
  'checks.snapshot.running': 'Another snapshot is already running.',
  'checks.snapshot.mergedBusy':
    'Merged HEAD {commit}, but its Snapshot did not run: {reason} Run Snapshot again on main.',
  'checks.snapshot.aborted': 'The Snapshot was stopped before it completed.',
  'checks.snapshot.noRunner': 'No Snapshot runner is available.',
  'checks.snapshot.noReason': 'The Snapshot did not pass and supplied no diagnostic.',
  'checks.snapshot.identity':
    'Snapshot cannot start because the process identity query failed. Check process inspection access and retry. Lock path: {path}',
  'checks.snapshot.owner':
    'Cannot identify the owner of the Snapshot lock at {path}. Check process inspection access. Remove that lock only after confirming no Snapshot is running.',
  'checks.snapshot.lock.access':
    'Cannot create the Snapshot lock at {path}. Check file access and try again.',
  'checks.snapshot.definition':
    'The committed product or prototype definition on main could not be read; release is closed.',
  'checks.snapshot.incomplete': 'Snapshot for HEAD {commit} did not complete.',
  'checks.snapshot.evidence.missing':
    'No Snapshot evidence exists for HEAD {commit}. Run Snapshot on main. Evidence: {path}',
  'checks.snapshot.evidence.empty':
    'Snapshot evidence is empty at {path}; release of HEAD {commit} is closed. Run Snapshot on main.',
  'checks.snapshot.evidence.corrupt':
    'Snapshot evidence is corrupt at {path}; release of HEAD {commit} is closed. Run Snapshot on main.',
  'checks.snapshot.evidence.unreadable':
    'Snapshot evidence cannot be read or written at {path}; release of HEAD {commit} is closed. Fix access and run Snapshot on main.',
  'checks.snapshot.evidence.open':
    'Snapshot evidence could not be written or removed at {path}. Release is still open on the earlier passing Snapshot for HEAD {commit}. Fix file access and run Snapshot again.',
  'checks.snapshot.evidence.stale':
    'Snapshot evidence belongs to {previous}, not main HEAD {commit}. Run Snapshot on main.',
  'checks.snapshot.evidence.locked':
    'A Snapshot lock is present at {path}. Run Snapshot to verify its owner before releasing HEAD {commit}.',
  'checks.snapshot.clean':
    'Main has uncommitted work. Commit or set it aside before running Snapshot.',
  'checks.snapshot.plan': "The change's snapshot checks could not be read; release is held.",
  'checks.environment.root': 'The product checkout could not be found; checks have stopped.',
  'checks.snapshot.commit': 'Main moved; run the snapshot again for the current commit.',
  'checks.snapshot.moved':
    'This Snapshot ran for {previous}; main moved to HEAD {commit}. Run Snapshot again for the current commit.',
  'checks.snapshot.afterMerge': 'The screen snapshot runs after the merge, on main.',
  'checks.snapshot.failed':
    'Snapshot for main HEAD {commit} failed. {reason} Fix or revert the change, then run Snapshot on main.',
};
const messages = createI18n({ catalogs: [{ en, es }] });
export const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );

export const checkNotice = (afterMerge: boolean): string =>
  [
    t('checks.environment.withoutSettings'),
    t('checks.environment.fileAccess'),
    ...(afterMerge ? [t('checks.snapshot.afterMerge')] : []),
  ].join(' ');
