import { z } from 'zod';
import { zId, zLocale } from '../common.ts';
import { MAX_BLOCKS } from './content-blocks.ts';
import { RECORD_STATUSES } from './content-records.ts';
import { zKey, zKind } from './content-schemas.ts';

/**
 * Import and export of records (contract 4's `import_records` and `export_records`), in two open
 * formats: Markdown with front matter, one file a record, and JSON, one file of many. An export's
 * files are an import's: send them back and the same records come back as drafts.
 */

/** The open formats import and export speak. */
export const CONTENT_FORMATS = ['markdown', 'json'] as const;

/** The most records one import takes, and one export gives (filter by kind or language past it). */
export const MAX_TRANSFER_RECORDS = 500;

/** The most characters one import's files hold together (the server reads at most 1 MiB a request). */
export const MAX_IMPORT_CHARS = 1_000_000;

/** Which version of a record an exported one is: its live one, its draft, or (taken down) its newest. */
export const TRANSFER_VERSIONS = ['live', 'draft', 'previous'] as const;

/**
 * A record in a file: Markdown's front matter (with the body below it) or one of a JSON file's
 * `records`. Only the shape is checked here; the kind, path, fields and blocks are checked by the
 * save, as any edit's are. `kind` and `locale` may come from the import instead. `status` and
 * `version` say what the record was where it came from; an import reads neither.
 */
export const TransferRecord = z
  .object({
    kind: zKind.optional(),
    locale: zLocale.optional(),
    key: zKey.optional(),
    status: z.enum(RECORD_STATUSES).optional(),
    version: z.enum(TRANSFER_VERSIONS).optional(),
    path: z.string().max(300),
    title: z.string().max(200),
    summary: z.string().max(500).optional(),
    /** Kept as given (not copied key by key), so any field name stays an own key. */
    fields: z
      .custom<Record<string, unknown>>(
        (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
        'an object',
      )
      .default(() => ({})),
    body: z.array(z.unknown()).max(MAX_BLOCKS).default([]),
  })
  .strict();
export type TransferRecord = z.infer<typeof TransferRecord>;

/** A JSON export file: its records, each read on its own so one bad record refuses only itself. */
export const TransferJsonFile = z
  .object({ records: z.array(z.unknown()).max(MAX_TRANSFER_RECORDS) })
  .strict();

/** A file in or out: its name (a path in a folder for Markdown) and its text. */
export const TransferFile = z.object({ name: z.string().min(1).max(300), text: z.string() });
export type TransferFile = z.infer<typeof TransferFile>;

/**
 * What a dry run saw of one record: the record it would change (its draft, revision and live
 * version, or none) and the record imported. `confirm` applies a record only while its
 * fingerprint is still the same ("unchanged since the dry run"); else it is refused with
 * `draft_changed`.
 */
export const zFingerprint = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * Imports records as drafts, never published. Without `confirm`, a dry run: nothing is saved,
 * and each record says what would happen. With it, each record whose fingerprint (by `ref`) is
 * unchanged since the dry run is saved. An existing record at the path, in that language, gets a
 * new draft; any other path makes a new record.
 */
export const ImportRecordsBody = z.object({
  format: z.enum(CONTENT_FORMATS),
  /** For records whose file doesn't name their kind or language. */
  kind: zKind.optional(),
  locale: zLocale.optional(),
  files: z
    .array(TransferFile.extend({ text: z.string().max(MAX_IMPORT_CHARS) }))
    .min(1)
    .max(MAX_TRANSFER_RECORDS)
    .refine((files) => files.reduce((n, f) => n + f.text.length, 0) <= MAX_IMPORT_CHARS, {
      message: 'at most 1,000,000 characters in all',
    })
    .refine((files) => new Set(files.map((f) => f.name)).size === files.length, {
      message: 'each file name once',
    }),
  confirm: z.boolean().default(false),
  /** The dry run's fingerprints, by each record's `ref` (a refused record's null, as it gave). */
  fingerprints: z.record(z.string().max(320), zFingerprint.nullable()).default({}),
});
export type ImportRecordsBody = z.infer<typeof ImportRecordsBody>;

export const IMPORT_OUTCOMES = ['create', 'update', 'unchanged', 'refused'] as const;
export type ImportOutcomeName = (typeof IMPORT_OUTCOMES)[number];

/** One record's outcome: what a dry run would do, or what `confirm` did. */
export const ImportOutcome = z.object({
  /** The file's name; a JSON file's record adds `#<index>`, from 0. */
  ref: z.string(),
  kind: z.string().nullable(),
  locale: z.string().nullable(),
  path: z.string().nullable(),
  outcome: z.enum(IMPORT_OUTCOMES),
  /** An update would cancel (or, confirmed, cancelled) the draft's schedule: schedule it again. */
  cancelsSchedule: z.boolean(),
  /** The record updated, unchanged, or (after `confirm`) created. */
  itemId: zId.nullable(),
  /**
   * What `confirm` sends back for this record. A record refused by its save has one too, so
   * `confirm` tries it again and gives the same reason; null when refused before that.
   */
  fingerprint: zFingerprint.nullable(),
  /** Why it was refused: the refusal's code, sentence and details, as any edit's. */
  reason: z
    .object({
      code: z.string(),
      message: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
    })
    .nullable(),
});
export type ImportOutcome = z.infer<typeof ImportOutcome>;

export const ImportRecordsResult = z.object({
  confirmed: z.boolean(),
  counts: z.record(z.enum(IMPORT_OUTCOMES), z.number().int()),
  records: z.array(ImportOutcome),
});
export type ImportRecordsResult = z.infer<typeof ImportRecordsResult>;

/**
 * Exports records of one kind, or of every record kind, in one language or all. Each record once:
 * its live version, or its draft with `drafts=true`; one without that version gives the other.
 */
export const ExportRecordsQuery = z.object({
  kind: zKind.optional(),
  locale: zLocale.optional(),
  format: z.enum(CONTENT_FORMATS),
  drafts: z.stringbool().default(false),
});

export const ExportRecordsResult = z.object({
  format: z.enum(CONTENT_FORMATS),
  count: z.number().int(),
  files: z.array(TransferFile),
});
export type ExportRecordsResult = z.infer<typeof ExportRecordsResult>;
