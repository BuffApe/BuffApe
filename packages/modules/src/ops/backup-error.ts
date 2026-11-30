import type { BackupFailure } from '@buffcore/contracts/ops';

/** A run that failed, with the code its row and Status show. Its message never holds the key. */
export class BackupError extends Error {
  override name = 'BackupError';
  readonly reason: BackupFailure;
  constructor(reason: BackupFailure, message: string, options?: ErrorOptions) {
    super(message, options);
    this.reason = reason;
  }
}

/** Run a step, its failure becoming `reason` (with the step's message, which holds no key). */
export async function step<T>(reason: BackupFailure, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw asBackupError(reason, error);
  }
}

/** A stream whose failure is `reason`: a dump that stops, a download cut off. */
export async function* guarded<T>(reason: BackupFailure, stream: AsyncIterable<T>) {
  try {
    yield* stream;
  } catch (error) {
    throw asBackupError(reason, error);
  }
}

function asBackupError(reason: BackupFailure, error: unknown): BackupError {
  if (error instanceof BackupError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new BackupError(reason, message, { cause: error });
}
