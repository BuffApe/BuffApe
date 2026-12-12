// The Kinds tab: each record kind's fields (every record's, the piece's own, the product's added
// ones), its path rule, whether it's listed, and who may do what, read from the composition's
// registries and contract 4's actions, never from a hand-written list.
import { CONTENT_ACTIONS, RecordContent, type RecordKindDef } from '@buffcore/contracts/content';
import type { App } from '@buffcore/server';
import { z } from 'zod';
import { recordFields, recordKinds } from '../records/kinds.ts';
import { piecesOf } from './owners.ts';
import type { StudioField, StudioKind, StudioRole, Usage } from './types.ts';

type Json = { type?: string | string[]; format?: string; items?: Json; anyOf?: Json[] };

/** A nullable or optional field's own schema: the choice that isn't null. */
const unwrap = (json: Json): Json => {
  const own = json.anyOf?.find((c) => c.type !== 'null');
  return own ? unwrap(own) : json;
};

/** A field's plain type, from its name and its schema. */
export function typeOf(name: string, schema: z.ZodType): string {
  if (name === 'path') return 'path';
  if (name === 'body') return 'blocks';
  let json: Json;
  try {
    json = unwrap(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Json);
  } catch {
    return 'other';
  }
  const type = Array.isArray(json.type) ? json.type.find((t) => t !== 'null') : json.type;
  if (type === 'string')
    return json.format === 'date-time' ? 'date' : json.format === 'uuid' ? 'id' : 'text';
  if (type === 'array') return json.items?.type === 'string' ? 'list' : 'other';
  if (type === 'boolean') return 'bool';
  if (type === 'number' || type === 'integer') return 'number';
  return 'other';
}

/** One field: whether a record must give it, and its default when it has one. */
export function fieldOf(name: string, schema: z.ZodType, origin: StudioField['origin']) {
  const field: StudioField = { name, type: typeOf(name, schema), need: 'required', origin };
  const empty = schema.safeParse(undefined);
  if (!empty.success) return field;
  if (empty.data === undefined) return { ...field, need: 'optional' as const };
  return { ...field, need: 'default' as const, default: JSON.stringify(empty.data) };
}

/** Every record's fields: the record's own shape, its `fields` aside (they are the kind's). */
const coreFields = (): StudioField[] =>
  Object.entries(RecordContent.shape)
    .filter(([name]) => name !== 'fields')
    .map(([name, schema]) =>
      name === 'body'
        ? { name, type: 'blocks', need: 'default' as const, default: '[]', origin: 'core' as const }
        : fieldOf(name, schema as z.ZodType, 'core'),
    );

function kindOf(app: App, def: RecordKindDef, piece: string, usage: Usage): StudioKind {
  const added = [...recordFields.entries(app).values()].filter((a) => a.kind === def.kind);
  return {
    kind: def.kind,
    piece,
    layout: def.layout,
    path: def.pathPrefix ? `${def.pathPrefix}/<slug>` : '/<path>',
    listed: def.listed !== false,
    feed: def.feed === true,
    fields: [
      ...coreFields(),
      ...Object.entries(def.fields).map(([name, s]) => fieldOf(name, s, 'piece')),
      ...added.flatMap((a) => Object.entries(a.fields).map(([n, s]) => fieldOf(n, s, 'product'))),
    ],
    usage,
  };
}

/** The record kinds, each with the package that declares it and its records' usage. */
export function studioKinds(app: App, usage: ReadonlyMap<string, Usage>): StudioKind[] {
  const pieceOf = piecesOf(app, recordKinds.name);
  return [...recordKinds.entries(app).values()].map((def) =>
    kindOf(app, def, pieceOf(def.kind), usage.get(def.kind) ?? { live: 0, drafts: 0 }),
  );
}

/**
 * Who may do what (contract 4): each role with the actions it gains over the roles below it, the
 * lowest role an action names first; and the actions a machine may call through MCP.
 */
export function studioRoles(): StudioRole[] {
  const roles = new Map<string, string[]>();
  for (const [name, decl] of Object.entries(CONTENT_ACTIONS)) {
    const lowest = decl.roles[0] as string;
    roles.set(lowest, [...(roles.get(lowest) ?? []), name]);
  }
  const machines = Object.entries(CONTENT_ACTIONS)
    .filter(([, decl]) => decl.mcp)
    .map(([name]) => name);
  return [
    ...[...roles].map(([role, actions]) => ({ role, actions })),
    { role: 'machines', actions: machines, machines: true as const },
  ];
}
