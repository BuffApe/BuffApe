import { lstatSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hostGitSync } from '../safe-git.ts';
import { t } from './command-environment.en.ts';
import { checkoutRoot } from './command-environment.ts';

export {
  readSnapshotEvidence,
  type SnapshotEvidence,
  writeSnapshotEvidence,
} from './snapshot-diagnostics-evidence.ts';

import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { readSnapshotEvidence } from './snapshot-diagnostics-evidence.ts';
import { snapshotFailure } from './snapshot-problems.ts';
export interface SnapshotTarget {
  root: string;
  commit: string;
  required: boolean;
}
function git(root: string, args: string[]): string {
  try {
    return hostGitSync(root, args, { maxBuffer: 64 * 1024 * 1024 }).trim();
  } catch {
    throw new Error(t('checks.snapshot.definition'));
  }
}

/** Git, rather than the spelling of a checkout, owns the one repository key. */
export function snapshotFiles(root: string): { evidence: string; lock: string } {
  const common = realpathSync.native(
    git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']),
  );
  return {
    evidence: join(common, 'ape-snapshot-evidence.json'),
    lock: join(common, 'ape-snapshot-validation.lock'),
  };
}

/** The git read that lists the committed definitions, and how to read its answer. */
export function definitionQuery(root: string, commit: string) {
  const config = statSync(join(root, 'buffcore.config.ts'), { throwIfNoEntry: false });
  const upper = statSync(join(root, 'BUFFCORE.CONFIG.TS'), { throwIfNoEntry: false });
  const ignoreCase = config && upper && config.dev === upper.dev && config.ino === upper.ino;
  // ls-tree cannot filter case-insensitively. Diff against the empty tree lists only
  // these definitions, with the same case rules as the filesystem probe above.
  const path = (file: string, insensitive: boolean) =>
    `:(${insensitive ? 'icase,' : ''}literal)${file}`;
  return {
    emptyTree: ['hash-object', '-t', 'tree', '--stdin'],
    list: (empty: string) => [
      'diff-tree',
      '--relative',
      '--no-commit-id',
      '--name-only',
      '-r',
      empty,
      commit,
      '--',
      path('buffcore.config.ts', !!ignoreCase),
      path('prototype/scenes.ts', !!ignoreCase || !config),
    ],
    read: (out: string) => {
      const files = out.split('\n').map((file) => (ignoreCase ? file.toLowerCase() : file));
      return {
        product: files.includes('buffcore.config.ts'),
        // An unavailable probe cannot exempt a committed scene path with different casing.
        prototype: files.some(
          (file) => (config ? file : file.toLowerCase()) === 'prototype/scenes.ts',
        ),
      };
    },
  };
}

/** Probe the product filesystem, keeping committed definitions authoritative even after deletion. */
export function snapshotDefinition(
  root: string,
  commit: string,
): { product: boolean; prototype: boolean } {
  const query = definitionQuery(root, commit);
  return query.read(git(root, query.list(git(root, query.emptyTree))));
}

/** A landed merge still needs Snapshot when its definition cannot be inspected. */
export function requiresSnapshot(root: string, commit: string): boolean {
  try {
    return snapshotDefinition(root, commit).prototype;
  } catch {
    return true;
  }
}

/** A committed scene definition requires proof even when its working file was deleted. */
export function snapshotTarget(root: string): SnapshotTarget {
  const main = checkoutRoot(root, 'main');
  const commit = git(main, ['rev-parse', '--verify', 'HEAD']);
  const definition = snapshotDefinition(main, commit);
  if (!definition.product) throw new Error(t('checks.snapshot.definition'));
  return { root: main, commit, required: definition.prototype };
}

/** Only complete, commit-bound evidence can open either release door. */
export function snapshotProblem(
  target: SnapshotTarget,
  resolved?: { evidence: string; lock: string },
): SafeDiagnostics | undefined {
  if (!target.required) return;
  // No run text to hide: the empty failure never needs the checkout's settings.
  const failed = () => snapshotFailure(target.root, [], { redact: (text) => text });
  let files = resolved;
  try {
    files ??= snapshotFiles(target.root);
    lstatSync(files.lock);
    return failed();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return failed();
  }
  const saved = readSnapshotEvidence(target.root, files?.evidence);
  if (saved.state !== 'record' || saved.evidence.commit !== target.commit) return failed();
  return saved.evidence.result === 'passed' ? undefined : (saved.evidence.diagnostics ?? failed());
}
