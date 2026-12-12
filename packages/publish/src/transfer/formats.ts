import {
  type CONTENT_FORMATS,
  MAX_TRANSFER_RECORDS,
  type RecordStatus,
  type SavedBlock,
  type TRANSFER_VERSIONS,
  type TransferFile,
  TransferJsonFile,
  TransferRecord,
} from '@buffcore/contracts/content';
import type { AppError } from '@buffcore/server';
import { badFile, badRecord, tooManyRecords } from './errors.ts';
import { readFrontMatter, writeFrontMatter } from './front-matter.ts';
import { readBody, writeBody } from './markdown.ts';

/**
 * Records as files, and files as records, in the two formats: Markdown (front matter with every
 * part but the body, which follows as Markdown), one file a record, named
 * `<kind>/<locale><path>.md`; and JSON, one `records.json` holding `{ "records": [...] }`.
 */

export type Format = (typeof CONTENT_FORMATS)[number];

/** A record as an export writes it: no person, only what the record's version holds. */
export interface ExportedRecord {
  kind: string;
  locale: string;
  key: string;
  path: string;
  title: string;
  summary?: string;
  status: RecordStatus;
  version: (typeof TRANSFER_VERSIONS)[number];
  fields: Record<string, unknown>;
  body: SavedBlock[];
}

/** One record read from a file, by its `ref`, or why it can't be read. */
export interface Entry {
  ref: string;
  record?: TransferRecord;
  refused?: AppError;
}

/** How deep a record's values may nest: deeper is refused before anything walks it. */
const MAX_DEPTH = 32;

/** Whether a value nests deeper than `MAX_DEPTH`, found without recursion. */
function tooDeep(value: unknown): boolean {
  const stack: [unknown, number][] = [[value, 0]];
  for (let next = stack.pop(); next; next = stack.pop()) {
    const [node, depth] = next;
    if (depth > MAX_DEPTH) return true;
    if (node && typeof node === 'object')
      for (const child of Object.values(node)) stack.push([child, depth + 1]);
  }
  return false;
}

/** The record's shape, or the refusal naming each problem. */
function shaped(value: unknown): TransferRecord {
  if (tooDeep(value)) throw badRecord([{ path: '', message: `nested deeper than ${MAX_DEPTH}` }]);
  const parsed = TransferRecord.safeParse(value);
  if (parsed.success) return parsed.data;
  throw badRecord(
    parsed.error.issues.map((issue) => ({ path: issue.path.join('/'), message: issue.message })),
  );
}

/** Read one record; a refusal is kept for that record alone. */
function entry(ref: string, read: () => TransferRecord): Entry {
  try {
    return { ref, record: read() };
  } catch (error) {
    return { ref, refused: error as AppError };
  }
}

function markdownRecord(text: string): TransferRecord {
  const { data, body, bodyLine } = readFrontMatter(text);
  return shaped({ ...data, body: readBody(body, bodyLine) });
}

function jsonEntries(file: TransferFile): Entry[] {
  let records: unknown[];
  try {
    records = TransferJsonFile.parse(JSON.parse(file.text)).records;
  } catch {
    return [{ ref: file.name, refused: badFile(1) }];
  }
  return records.map((value, i) => entry(`${file.name}#${i}`, () => shaped(value)));
}

/** Every record in the files, in order; refused past the most one import takes. */
export function readFiles(format: Format, files: readonly TransferFile[]): Entry[] {
  const entries = files.flatMap((file) => {
    const text = file.text.replace(/\r\n?/g, '\n');
    return format === 'json'
      ? jsonEntries({ ...file, text })
      : [entry(file.name, () => markdownRecord(text))];
  });
  if (entries.length > MAX_TRANSFER_RECORDS) throw tooManyRecords;
  return entries;
}

const markdownName = (r: ExportedRecord) =>
  `${r.kind}/${r.locale}${r.path === '/' ? '/index' : r.path}.md`;

function markdownText({ body, ...head }: ExportedRecord): string {
  return `${writeFrontMatter({ ...head })}\n\n${writeBody(body)}\n`;
}

/** The records as an export's files. */
export function writeFiles(format: Format, records: readonly ExportedRecord[]): TransferFile[] {
  if (format === 'json')
    return [{ name: 'records.json', text: `${JSON.stringify({ records }, null, 2)}\n` }];
  return records.map((r) => ({ name: markdownName(r), text: markdownText(r) }));
}
