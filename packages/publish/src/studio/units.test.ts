// @vitest-environment node
// The studio read's pure parts: a field's plain type and need, a block's sample settings made from
// its schema, the owner of a registry entry, and the usage reads with no kinds to count.
import type { BlockDefinition } from '@buffcore/contracts/content';
import type { App, Ctx } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fieldOf, studioKinds, typeOf } from './kinds.ts';
import { localeOf, ownersOf, piecesOf } from './owners.ts';
import { sampleOf, sampleValue } from './samples.ts';
import { segment } from './starters.ts';
import { blockUsage, kindUsage, olderBlocks } from './usage.ts';

const block = (type: string, settings: z.ZodType) =>
  ({ type, version: 1, settings }) as unknown as BlockDefinition;

describe('a field’s plain type and need', () => {
  it('names each type a record field can have', () => {
    expect(typeOf('path', z.string())).toBe('path');
    expect(typeOf('body', z.array(z.unknown()))).toBe('blocks');
    expect(typeOf('title', z.string())).toBe('text');
    expect(typeOf('at', z.iso.datetime())).toBe('date');
    expect(typeOf('ref', z.uuid())).toBe('id');
    expect(typeOf('tags', z.array(z.string()))).toBe('list');
    expect(typeOf('scores', z.array(z.number()))).toBe('other');
    expect(typeOf('on', z.boolean())).toBe('bool');
    expect(typeOf('n', z.number())).toBe('number');
    expect(typeOf('i', z.int().nullable())).toBe('number');
    expect(typeOf('j', z.number().or(z.string()))).toBe('number');
    expect(typeOf('k', z.union([z.null(), z.null()]))).toBe('other');
    expect(typeOf('meta', z.object({}))).toBe('other');
    expect(typeOf('odd', {} as z.ZodType)).toBe('other');
  });

  it('says whether a record must give a field, and its default', () => {
    expect(fieldOf('a', z.string(), 'piece').need).toBe('required');
    expect(fieldOf('b', z.string().optional(), 'piece').need).toBe('optional');
    expect(fieldOf('c', z.array(z.string()).default([]), 'product')).toEqual({
      name: 'c',
      type: 'list',
      need: 'default',
      default: '[]',
      origin: 'product',
    });
  });
});

describe('a block’s sample settings', () => {
  it('uses a known example, else settings made from the schema', () => {
    expect(sampleOf(block('heading', z.object({ level: z.number(), text: z.string() })))).toEqual({
      level: 2,
      text: 'Plan your week in minutes',
    });
    const settings = z.object({
      kind: z.literal('note'),
      tone: z.enum(['info', 'warn']),
      size: z.number().default(3),
      label: z.string().nullable(),
      either: z.union([z.number(), z.string()]),
      count: z.int().min(4),
      shown: z.boolean(),
      items: z.array(z.object({ title: z.string().min(12) })).min(3),
      any: z.unknown(),
      nothing: z.union([z.null(), z.null()]),
    });
    expect(sampleOf(block('x.card', settings))).toEqual({
      kind: 'note',
      tone: 'info',
      size: 3,
      label: 'Sample text',
      either: 1,
      count: 4,
      shown: false,
      items: Array.from({ length: 3 }, () => ({ title: 'Sample text.' })),
      any: null,
      nothing: null,
    });
  });

  it('reads each JSON Schema form', () => {
    expect(sampleValue({ anyOf: [{ type: 'null' }, { type: 'boolean' }] })).toBe(false);
    expect(sampleValue({ oneOf: [{ type: 'null' }] })).toBeNull();
    expect(sampleValue({ type: ['null', 'number'], minimum: 5 })).toBe(5);
    expect(sampleValue({ type: 'array' })).toEqual([null, null]);
    expect(sampleValue({ type: 'object' })).toEqual({});
  });

  it('draws nothing when no sample fits or the schema can’t be read', () => {
    expect(
      sampleOf(
        block(
          'x.never',
          z.object({ a: z.string() }).refine(() => false),
        ),
      ),
    ).toBeUndefined();
    expect(sampleOf(block('x.odd', {} as z.ZodType))).toBeUndefined();
    expect(sampleOf(block('x.text', z.string()))).toBeUndefined();
  });
});

describe('who added a registry entry', () => {
  it('is the first module that contributes it', () => {
    const app = {
      modules: [
        { key: 'core' },
        { key: 'a', contributes: [{ to: 'r' }, { to: 'other', entries: { x: 1 } }] },
        { key: 'b', contributes: [{ to: 'r', entries: { x: 1, y: 1 } }] },
        { key: 'c', contributes: [{ to: 'r', entries: { y: 1 } }] },
      ],
    } as unknown as App;
    expect(piecesOf(app, 'r')('z')).toBe('publish');
    expect(localeOf({ product: { locales: [] } } as unknown as App)).toBe('en');
    expect(localeOf({ product: { locales: ['es'] } } as unknown as App)).toBe('es');
    expect(ownersOf(app, 'r')).toEqual(
      new Map([
        ['x', 'b'],
        ['y', 'b'],
      ]),
    );
  });
});

describe('usage with no kinds', () => {
  it('reads nothing', async () => {
    const ctx = {} as Ctx;
    expect((await blockUsage(ctx, [])).size).toBe(0);
    expect((await kindUsage(ctx, [])).size).toBe(0);
    expect((await olderBlocks(ctx, [], new Map())).size).toBe(0);
  });
});

describe('a kind with no path prefix, unlisted, from no known piece', () => {
  it('lives at its own path, is publish’s, and has no records yet', () => {
    const kinds = new Map([['page', { kind: 'page', layout: 'site', fields: {}, listed: false }]]);
    const app = {
      modules: [],
      composition: { registries: new Map([['publish.kinds', kinds]]) },
    } as unknown as App;
    expect(studioKinds(app, new Map())[0]).toMatchObject({
      kind: 'page',
      piece: 'publish',
      path: '/<path>',
      listed: false,
      feed: false,
      usage: { live: 0, drafts: 0 },
    });
  });
});

describe('a starter draft’s path segment', () => {
  it('is the template’s name, made safe for a path', () => {
    expect(segment('blog.Post Ideas!')).toBe('post-ideas');
    expect(segment('solo')).toBe('solo');
    expect(segment('x.!!')).toBe('start');
    expect(segment('x.')).toBe('x');
  });
});
