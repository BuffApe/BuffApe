import type { SnapshotAccessSentence } from '@buffcore/contracts/workbench';
import { t } from './messages.ts';

/** A snapshot that cannot start, in one sentence a person can act on. */
export class SnapshotRefused extends Error {
  readonly details: string[];
  constructor(message: string) {
    super(message);
    this.details = [message];
  }
}

/** Carry a fixed catalog key through capture without carrying the system error. */
export class SnapshotAccessRefused extends SnapshotRefused {
  readonly sentence: SnapshotAccessSentence;
  constructor(sentence: SnapshotAccessSentence) {
    super(t(sentence));
    this.sentence = sentence;
  }
}
