import {
  pathAllowed,
  type RecordFieldsDef,
  type RecordKindDef,
  recordSchema,
} from '@buffcore/contracts/content';
import { contentKinds } from '@buffcore/modules/content';
import { type App, type Contribution, registry } from '@buffcore/server';
import type { z } from 'zod';
import { currentBody } from '../blocks/check.ts';
import { shownAt } from '../seams/gates.ts';
import { notARecordKind } from './errors.ts';

/** A field that would break a live record when added: one with neither a default nor `optional`. */
const required = (fields: RecordKindDef['fields']) =>
  Object.entries(fields).find(([, schema]) => !schema.safeParse(undefined).success)?.[0];

/** The start's check on a record kind: keyed by its kind, a prefix a record may take, fields that can be added. */
export function checkKind(def: RecordKindDef, key: string): string | undefined {
  if (def.kind !== key) return `its key must be its kind, "${def.kind}"`;
  if (def.pathPrefix && !pathAllowed(def.pathPrefix))
    return `"${def.pathPrefix}" isn't a path a record may take`;
  const name = required(def.fields);
  if (name) return `field "${name}" must be optional or have a default`;
}

/** The start's check on added fields: each optional or with a default. */
export function checkFields(def: RecordFieldsDef): string | undefined {
  const name = required(def.fields);
  if (name) return `field "${name}" must be optional or have a default`;
}

/** The record kinds, by kind: a piece or the product adds one with `recordKind(def)`. */
export const recordKinds = registry<RecordKindDef>('publish.kinds', { check: checkKind });

/**
 * The start's check on added fields once every package's are in: the kind they name is declared
 * (by its full name, `docs.doc`), so a misnamed kind doesn't leave its fields refused on every save.
 */
export function checkFieldsKind(
  def: RecordFieldsDef,
  _key: string,
  registries: ReadonlyMap<string, ReadonlyMap<string, unknown>>,
): string | undefined {
  const kinds = [...(registries.get(recordKinds.name)?.keys() ?? [])];
  if (kinds.includes(def.kind)) return;
  const names = Object.keys(def.fields).map((name) => `"${name}"`);
  const known = kinds.length ? kinds.map((k) => `"${k}"`).join(', ') : 'none';
  return `field ${names.join(', ')} names record kind "${def.kind}", which no package declares (declared: ${known})`;
}

/**
 * Fields added to a kind the adder doesn't own (the seam), by a key of the adder's choosing:
 * `recordFields.add({ 'extras.reading_time': { kind: DOC_KIND, fields: { reading_time: z.number().optional() } } })`.
 * Each must be optional or have a default, so a new field never breaks a live record, and its kind
 * is named in full (`docs.doc`) and declared.
 */
export const recordFields = registry<RecordFieldsDef>('publish.fields', {
  check: checkFields,
  checkComposed: checkFieldsKind,
});

/** The record kind declared as `kind`, or the refusal. */
export function recordKindOf(app: App, kind: string): RecordKindDef {
  const def = recordKinds.entries(app).get(kind);
  if (!def) throw notARecordKind;
  return def;
}

const schemas = new WeakMap<App, Map<string, z.ZodType>>();

/**
 * The schema a kind's versions are checked by: its own fields and every field added to it. An
 * added field whose name the kind already has is a composition mistake, so it throws.
 */
export function kindSchema(app: App, def: RecordKindDef): z.ZodType {
  const cached = schemas.get(app)?.get(def.kind);
  if (cached) return cached;
  const added = [...recordFields.entries(app).values()].filter((a) => a.kind === def.kind);
  const names = new Set(Object.keys(def.fields));
  for (const a of added) {
    for (const name of Object.keys(a.fields)) {
      if (names.has(name))
        throw new Error(`Field "${name}" is added to record kind "${def.kind}" twice`);
      names.add(name);
    }
  }
  const schema = recordSchema(def, added);
  const byKind = schemas.get(app) ?? new Map<string, z.ZodType>();
  byKind.set(def.kind, schema);
  schemas.set(app, byKind);
  return schema;
}

/**
 * The actions content's generic doors name for a record kind, which they refuse: a record's paths
 * are kept here, so it is written only through these.
 */
const RECORD_ACTIONS = {
  create: 'publish.create_record',
  update: 'publish.update_record',
  publish: 'publish.publish_record',
  rollBack: 'publish.roll_back_record',
};

/** A record's content as content's generic reads give it: its body at this release's blocks. */
const readRecord = (app: App, content: Record<string, unknown>) => ({
  ...content,
  body: currentBody(app, content.body),
});

/** Whether a live version of `kind` is in its window now (`pageGates`), for content's read. */
const shownRecord = (kind: string) => (app: App, content: Record<string, unknown>) =>
  shownAt(app, { kind, fields: (content.fields ?? {}) as Record<string, unknown> }).state ===
  'shown';

/**
 * What a package puts in `contributes` to declare a record kind: the kind itself, and content's
 * kind for it, checked by `kindSchema` on every save, refused at content's generic doors, and read
 * there with its body upgraded (`currentBody`), and only while its window shows it (`pageGates`).
 */
export const recordKind = (def: RecordKindDef): Contribution[] => [
  recordKinds.add({ [def.kind]: def }),
  contentKinds.add({
    [def.kind]: {
      schema: (app: App) => kindSchema(app, def),
      writtenBy: RECORD_ACTIONS,
      read: readRecord,
      shown: shownRecord(def.kind),
    },
  }),
];
