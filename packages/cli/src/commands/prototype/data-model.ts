// The data model a prototype implies, read from its sample data (`prototype/data/`): each list of
// records with an `id` is a record type, its fields typed from the values, and an `…Id` field a
// relationship. Plain functions over plain data; `data.ts` loads the files and the approved model.

/** A field's type, as its sample values show it. */
export type FieldType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'list'
  | 'object'
  | 'unknown';

export interface DataField {
  name: string;
  /** The type its values have; `unknown` when every sample is empty. */
  type: FieldType;
  /** Every sample row has a value (not missing, not null). */
  required: boolean;
  /** The first sample value, when one has a value. */
  example?: unknown;
}

export interface DataRecord {
  /** The export's name, e.g. `notes`. */
  name: string;
  /** Where its sample rows are, from the product's root. */
  file: string;
  fields: DataField[];
  rows: Record<string, unknown>[];
}

export interface DataRelationship {
  from: string;
  field: string;
  /** The record type it points at: a record's name when one matches, else the field's words. */
  to: string;
  many: boolean;
  /** In plain words, e.g. "Each row in notes belongs to one account (accountId)." */
  words: string;
}

export interface DataModel {
  records: DataRecord[];
  relationships: DataRelationship[];
}

/** One difference from the approved model. */
export interface DataChange {
  change: 'added' | 'removed' | 'changed';
  record: string;
  field?: string;
  /** For a changed field: its type and whether it is required, before and after. */
  from?: string;
  to?: string;
}

const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Lists of plain objects that each have an `id`: sample records. */
const isRecordList = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) && value.length > 0 && value.every((v) => isRow(v) && 'id' in v);

function typeOf(value: unknown): FieldType {
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return 'datetime';
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? 'date' : 'text';
  }
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (Array.isArray(value)) return 'list';
  return isRow(value) ? 'object' : 'unknown';
}

const filled = (value: unknown) => value !== undefined && value !== null;

/** A record type's fields, in the order the rows first name them. */
function fieldsOf(rows: Record<string, unknown>[]): DataField[] {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return names.flatMap((name) => {
    const values = rows.map((row) => row[name]);
    if (values.some((v) => typeof v === 'function')) return [];
    const first = values.find(filled);
    return [
      {
        name,
        type: first === undefined ? 'unknown' : typeOf(first),
        required: values.every(filled),
        ...(first === undefined ? {} : { example: first }),
      },
    ];
  });
}

/**
 * `accountId` and `account_id` point at one account; `tagIds` and `tag_ids` at any number of tags.
 * A `displayId` is a short ID for people to read (`CS-4K7Q2M`), not a link.
 */
function pointsAt(field: string): { target: string; many: boolean } | undefined {
  const match = field.match(/^(.+?)(Ids?|_ids?)$/);
  if (!match?.[1] || !match[2] || field === 'displayId') return undefined;
  return { target: match[1], many: match[2].endsWith('s') };
}

/** A name in words: `sourceItem` and `source_item` are "source item". */
const words = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase();

/** The record named like `target` (`account` → `accounts`), case aside. */
function recordNamed(records: readonly DataRecord[], target: string): string | undefined {
  const want = target.toLowerCase();
  return records.find((r) => [want, `${want}s`, `${want}es`].includes(r.name.toLowerCase()))?.name;
}

/** A link in plain words: what each row points at, and whether the prototype has those rows. */
function linkWords(from: string, field: DataField, target: string, many: boolean, to?: string) {
  const what = many
    ? `any number of ${to ?? `${words(target)}s`}`
    : `one ${to ? `row in ${to}` : words(target)}`;
  const verb = many ? 'lists' : field.required ? 'belongs to' : 'may belong to';
  const none = to ? '' : ` The prototype has no sample ${words(target)} rows.`;
  return `Each row in ${from} ${verb} ${what} (${field.name}).${none}`;
}

function relationshipsOf(records: readonly DataRecord[]): DataRelationship[] {
  return records.flatMap((record) =>
    record.fields.flatMap((field) => {
      const link = pointsAt(field.name);
      if (!link) return [];
      const named = recordNamed(records, link.target);
      return [
        {
          from: record.name,
          field: field.name,
          to: named ?? link.target,
          many: link.many,
          words: linkWords(record.name, field, link.target, link.many, named),
        },
      ];
    }),
  );
}

/**
 * The model the sample data implies: from each data file's exports (by file, from the product's
 * root), every list of objects with an `id`.
 */
export function inferModel(files: Readonly<Record<string, Record<string, unknown>>>): DataModel {
  const records = Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([file, exports]) =>
      Object.entries(exports)
        .filter(([, value]) => isRecordList(value))
        .map(([name, rows]) => {
          const list = rows as Record<string, unknown>[];
          return { name, file, fields: fieldsOf(list), rows: list };
        }),
    );
  return { records, relationships: relationshipsOf(records) };
}

const shape = (f: DataField) => `${f.type}, ${f.required ? 'required' : 'optional'}`;

/** What changed from the approved model: record types and fields added, removed or changed. */
export function modelChanges(approved: DataModel, now: DataModel): DataChange[] {
  const before = new Map(approved.records.map((r) => [r.name, r]));
  const after = new Map(now.records.map((r) => [r.name, r]));
  const changes: DataChange[] = [];
  for (const record of now.records) {
    const old = before.get(record.name);
    if (!old) {
      changes.push({ change: 'added', record: record.name });
      continue;
    }
    const oldFields = new Map(old.fields.map((f) => [f.name, f]));
    for (const field of record.fields) {
      const was = oldFields.get(field.name);
      if (!was) changes.push({ change: 'added', record: record.name, field: field.name });
      else if (shape(was) !== shape(field))
        changes.push({
          change: 'changed',
          record: record.name,
          field: field.name,
          from: shape(was),
          to: shape(field),
        });
    }
    for (const field of old.fields)
      if (!record.fields.some((f) => f.name === field.name))
        changes.push({ change: 'removed', record: record.name, field: field.name });
  }
  for (const record of approved.records)
    if (!after.has(record.name)) changes.push({ change: 'removed', record: record.name });
  return changes;
}
