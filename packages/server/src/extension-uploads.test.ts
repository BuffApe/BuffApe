import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, expectTypeOf, it } from 'vitest';
import { readAddedList } from './added.ts';
import { resolveComposition } from './composition.ts';
import {
  type Ctx,
  defineExtension,
  defineModule,
  type ExtensionDeclares,
  type ExtensionManifest,
  extensionHandlerOf,
  hookPoint,
} from './index.ts';
import { createTestApp } from './testing.ts';

const box = { key: 'box', description: 'Keeps a file.' };
const grant = { package: '@test/box' };
const compose = (manifest: ExtensionManifest, uploads?: string[]) =>
  resolveComposition({
    modules: [defineExtension(manifest)],
    product: { extensions: { box: { ...grant, ...(uploads ? { uploads } : {}) } } },
  });

it('carries readonly upload kinds through the manifest and indexes only those declared', () => {
  expectTypeOf<ExtensionDeclares['uploads']>().toEqualTypeOf<readonly string[] | undefined>();
  expectTypeOf<ExtensionManifest['uploads']>().toEqualTypeOf<readonly string[] | undefined>();
  const uploads = ['attachment'];
  const result = compose({ ...box, uploads }, ['attachment', 'image']);
  expect(result.modules[0]?.extension).toEqual({ reads: [], hosts: [], uploads });
  uploads.push('image');
  expect(result.extensions.get('box')?.uploads).toEqual(['attachment']);
  expect(compose(box, ['attachment']).extensions.get('box')).toEqual({
    package: '@test/box',
    reads: [],
    hosts: [],
    added: false,
  });
});

it('refuses to start when an extension asks for an upload kind the product has not granted', () => {
  expect(() => compose({ ...box, uploads: ['attachment'] })).toThrow(
    "it keeps files of kind attachment, which its grant doesn't give",
  );
});

it('refuses malformed upload declarations in a JavaScript manifest', () => {
  const uploads = 'attachment' as unknown as readonly string[];
  expect(() => compose({ ...box, uploads }, ['attachment'])).toThrow(
    'uploads is a list of upload kind names in the manifest and its grant',
  );
});

it('accepts valid cloud grants and refuses malformed uploads in the added list', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-added-uploads-'));
  try {
    mkdirSync(join(dir, '.ape'));
    const file = join(dir, '.ape', 'added.json');
    const add = (uploads: unknown) =>
      writeFileSync(
        file,
        JSON.stringify({
          box: { ...grant, path: 'box', uploads },
        }),
      );
    add(['attachment']);
    expect(readAddedList(dir).box?.uploads).toEqual(['attachment']);
    add('attachment');
    expect(() => readAddedList(dir)).toThrow('.ape/added.json: "box": uploads is a list');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('binds a server hook to its owning extension and source account only while it runs', async () => {
  const source = hookPoint<(ctx: Ctx) => Promise<void>>('source.arrived', 'all', {
    extensionContext: true,
  });
  const accountId = '01928c6e-0000-7000-8000-0000000000aa';
  let received: Ctx | undefined;
  const manifest = defineExtension({
    ...box,
    uploads: ['attachment'],
    contributes: [
      source.add(async (ctx) => {
        received = ctx;
        ctx.accountId = 'changed';
        expect(extensionHandlerOf(ctx)).toMatchObject({ key: 'box', accountId });
        expect(extensionHandlerOf({ ...ctx })).toBeUndefined();
      }),
    ],
  });
  const t = await createTestApp({
    modules: [defineModule({ key: 'source', description: 'Hands off received files.' }), manifest],
    product: { extensions: { box: { ...grant, uploads: ['attachment'] } } },
  });
  try {
    const ctx = t.app.ctx();
    await ctx.em.transactional(async (em) => {
      await source.call(t.app, { ...ctx, em, accountId });
      expect(received).toBeDefined();
      expect(extensionHandlerOf(received as Ctx)).toBeUndefined();
    });
  } finally {
    await t.close();
  }
}, 120_000);
