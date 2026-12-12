import { MAX_IMPORT_CHARS, MAX_TRANSFER_RECORDS } from '@buffcore/contracts/content';
import { AppError } from '@buffcore/server';

/** Import's and export's refusals. Each message key is in `locales/`. */

/** A file that can't be read in its format: `details.line` names where (from 1). */
export const badFile = (line: number) =>
  new AppError(
    { code: 'invalid_file', status: 400, messageKey: 'publish.errors.transfer.invalidFile' },
    { line },
  );

/** A record without the shape of one (a kind, a language, a title, a path, fields, a body). */
export const badRecord = (issues: { path: string; message: string }[]) =>
  new AppError(
    { code: 'invalid_record', status: 400, messageKey: 'publish.errors.transfer.invalidRecord' },
    { issues },
  );

/** Two records of one import at one path in one language: the later ones are refused. */
export const duplicatePath = (path: string) =>
  new AppError(
    { code: 'duplicate_path', status: 409, messageKey: 'publish.errors.transfer.duplicatePath' },
    { path },
  );

/**
 * "Unchanged since the dry run": `confirm` applies a record only while its fingerprint is the
 * one the dry run gave. A save to the record, a new record at its path, or a changed file since
 * makes it this.
 */
export const draftChanged = new AppError({
  code: 'draft_changed',
  status: 409,
  messageKey: 'publish.errors.transfer.draftChanged',
});

/** More records than one import or export takes. */
export const tooManyRecords = new AppError(
  { code: 'too_many_records', status: 400, messageKey: 'publish.errors.transfer.tooMany' },
  { max: MAX_TRANSFER_RECORDS },
);

/** Two records of one import that change one record (its live path and its draft's): the later is refused. */
export const duplicateItem = new AppError({
  code: 'duplicate_item',
  status: 409,
  messageKey: 'publish.errors.transfer.duplicateItem',
});

/** An export larger than one import takes, so it couldn't be imported back. */
export const tooLarge = new AppError(
  { code: 'too_large', status: 400, messageKey: 'publish.errors.transfer.tooLarge' },
  { max: MAX_IMPORT_CHARS },
);
