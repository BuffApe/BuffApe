// The start's checks on record kinds and added fields, and a field added twice to one kind.
import { type App, defineModule, resolveComposition } from '@buffcore/server';
import { expect, it } from 'vitest';
import { z } from 'zod';
import {
  checkFields,
  checkKind,
  kindSchema,
  recordFields,
  recordKind,
  recordKindOf,
} from './kinds.ts';
import { recordsPrivacy } from './privacy.ts';

const doc = { kind: 'doc', layout: 'docs', pathPrefix: '/docs', fields: {} } as const;

/** An app whose composition holds only these added fields. */
const appWith = (fields: Record<string, unknown>) =>
  ({
    composition: { registries: new Map([['publish.fields', new Map(Object.entries(fields))]]) },
  }) as unknown as App;

it('refuses a kind under another key, a prefix a record can’t take, or a field that would break a record', () => {
  expect(checkKind(doc, 'doc')).toBeUndefined();
  expect(checkKind(doc, 'page')).toBe('its key must be its kind, "doc"');
  expect(checkKind({ ...doc, pathPrefix: '/v1/docs' }, 'doc')).toContain('/v1/docs');
  expect(checkKind({ ...doc, fields: { order: z.number() } }, 'doc')).toBe(
    'field "order" must be optional or have a default',
  );
  expect(checkKind({ ...doc, fields: { order: z.number().default(0) } }, 'doc')).toBeUndefined();
});

it('refuses an added field that is required', () => {
  expect(
    checkFields({ kind: 'doc', fields: { reading_time: z.number().optional() } }),
  ).toBeUndefined();
  expect(checkFields({ kind: 'doc', fields: { reading_time: z.number() } })).toContain(
    'reading_time',
  );
});

it('stops the start on a field added to a kind no package declares, naming both', () => {
  const m = (key: string, contributes: ReturnType<typeof recordKind>) =>
    defineModule({ key, description: `The ${key} package.`, contributes });
  const level = z.enum(['beginner', 'advanced']).optional();
  const start = (kind: string) =>
    resolveComposition({
      modules: [
        m('publish', []),
        m('extras', [recordFields.add({ 'extras.level': { kind, fields: { level } } })]),
        m('docs', recordKind({ ...doc, kind: 'docs.doc' })),
      ],
    });
  // The kind's package comes after the field's: every package's entries are in first.
  expect(start('docs.doc').registries.get('publish.fields')?.has('extras.level')).toBe(true);
  expect(() => start('doc')).toThrow(
    '"publish" refuses "extras.level" in "publish.fields" from "extras": field "level" names record kind "doc", which no package declares (declared: "docs.doc").',
  );
  const none = () =>
    resolveComposition({
      modules: [
        m('publish', []),
        m('extras', [recordFields.add({ 'extras.level': { kind: 'doc', fields: { level } } })]),
      ],
    });
  expect(none).toThrow('(declared: none)');
});

it('stops on a field added to a kind under a name it already has', () => {
  const twice = appWith({ a: { kind: 'doc', fields: { order: z.number().optional() } } });
  expect(() => kindSchema(twice, { ...doc, fields: { order: z.number().optional() } })).toThrow(
    'Field "order" is added to record kind "doc" twice',
  );
});

it('refuses a kind that isn’t a record kind', () => {
  const none = { composition: { registries: new Map() } } as unknown as App;
  expect(() => recordKindOf(none, 'tip')).toThrow(
    expect.objectContaining({ code: 'kind_unknown' }),
  );
});

it('has nothing of anyone’s to export or delete', async () => {
  const answers = recordsPrivacy.map((c) => (c as { answer: () => Promise<unknown> }).answer);
  for (const answer of answers) expect(await answer()).toEqual({});
});
