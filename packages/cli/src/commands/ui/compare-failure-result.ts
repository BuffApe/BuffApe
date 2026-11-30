import { ApprovalRefusal } from '../approval-rules.ts';
import { CompareFailure } from '../prototype/compare-failure.ts';
import { snapshotFailure } from './snapshot-problems.ts';

/** A comparison that could not run: a fixed sentence and, when known, its version number. */
export function compareFailed(root: string, error: unknown) {
  const known = error instanceof CompareFailure;
  const failure = known ? error : new CompareFailure('unexpected');
  return {
    // A known cause or a refusal of the record is a failed comparison (exit 1); a fault is exit 2.
    kind: known || error instanceof ApprovalRefusal ? ('failed' as const) : ('refused' as const),
    diagnostics: snapshotFailure(root, [], {
      sentence: failure.sentence,
      version: failure.version,
    }),
  };
}

/** The stable cause `--json` gives beside the sentence: `ui.compare.noVersion` is `noVersion`. */
export function compareReason(sentence: string | undefined) {
  return sentence?.startsWith('ui.compare.')
    ? { reason: sentence.slice('ui.compare.'.length) }
    : {};
}
