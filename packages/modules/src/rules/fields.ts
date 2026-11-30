import type { RuleField } from '@buffcore/contracts/rules';
import type { FoundRoute } from '@buffcore/server';
import type { z } from 'zod';

/**
 * The fields of an action's input a rule's condition can name, from its route's schemas: each
 * plain value of its path, query and body (`body.amount`), never an ID, a list or an object.
 */

type Def = { type: string; innerType?: z.ZodType; format?: string };
const defOf = (schema: z.ZodType) => (schema as unknown as { def: Def }).def;

const TYPES: Record<string, RuleField['type']> = {
  number: 'number',
  string: 'text',
  enum: 'text',
  boolean: 'yes-no',
};

/** A value's kind, through `.optional()`, `.nullable()` and `.default()`; null when it isn't plain. */
function typeOf(schema: z.ZodType): RuleField['type'] | null {
  let def = defOf(schema);
  while (def.innerType) def = defOf(def.innerType);
  if (def.format === 'uuid' || def.format === 'guid') return null;
  return TYPES[def.type] ?? null;
}

export function fieldsOf(found: FoundRoute): RuleField[] {
  return (['params', 'query', 'body'] as const).flatMap((where) => {
    const schema = found.route[where] as z.ZodType | undefined;
    const shape = schema && defOf(schema).type === 'object' ? (schema as z.ZodObject).shape : {};
    return Object.entries(shape).flatMap(([name, value]) => {
      const type = typeOf(value as z.ZodType);
      return type ? [{ key: `${where}.${name}`, type }] : [];
    });
  });
}
