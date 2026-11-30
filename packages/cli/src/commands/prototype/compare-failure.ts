import type { DiagnosticSentence } from '@buffcore/contracts/workbench';
import { MilestoneVersionsPending } from './milestone-key.ts';

/**
 * Why a comparison cannot run. Each one is a fixed sentence (`ui.compare.<reason>`, en and es),
 * so no path or Git text reaches a person. A snapshot failure can also name a version number.
 */
export type CompareReason =
  | 'notVersion'
  | 'unknownChange'
  | 'noVersion'
  | 'noFromSnapshot'
  | 'noToSnapshot'
  | 'noCheckoutSnapshot'
  | 'noGit'
  | 'unexpected';

export class CompareFailure extends Error {
  readonly reason: CompareReason;
  readonly sentence: DiagnosticSentence;
  readonly version?: number;
  constructor(reason: CompareReason, version?: number) {
    super(`compare: ${reason}`);
    this.reason = reason;
    this.sentence = `ui.compare.${reason}`;
    this.version = version;
  }
}

/** A version as a person writes it: `4` or `v4`. */
export function parseVersion(text: string): number {
  const found = /^v?(\d+)$/i.exec(text.trim());
  const version = found ? Number(found[1]) : Number.NaN;
  if (!Number.isSafeInteger(version) || version < 1) throw new CompareFailure('notVersion');
  return version;
}

/** Give the read's failure a fixed reason, preserving already classified failures. */
export function reading<T>(reason: CompareReason, read: () => T, version?: number): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof CompareFailure || error instanceof MilestoneVersionsPending) throw error;
    if (error instanceof Error && error.cause instanceof CompareFailure) throw error.cause;
    throw new CompareFailure(reason, version);
  }
}
