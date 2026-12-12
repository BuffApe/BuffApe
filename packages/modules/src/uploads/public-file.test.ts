// `productUploadFile`: an extension reads a ready file the product owns, of a kind its grant names;
// never an account's upload, one still waiting, one past its day, or without a grant.
import { defineExtension } from '@buffcore/server';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { productUploadFile } from './index.ts';
import { ACCOUNT, mia, owner, type UploadsTest, uploadsApp } from './testing.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

let u: UploadsTest;
beforeAll(async () => {
  u = await uploadsApp({
    extensions: {
      shower: { package: '@test/shower', uploads: ['shared', 'photo'] },
      bare: { package: '@test/bare' },
    },
    modules: [
      defineExtension({ key: 'shower', description: 'Shows files.', uploads: ['shared', 'photo'] }),
      defineExtension({ key: 'bare', description: 'Shows nothing.' }),
    ],
  });
});
afterAll(() => u?.close());

it('reads a ready product file within the grant, and nothing else', async () => {
  const png = { 'content-type': 'image/png' };
  const shared = (await u.upload('shared', 'pic', { ...owner, ...png })).json().id as string;
  const own = (await u.upload('photo', 'mine', { ...mia, ...png }, `?accountId=${ACCOUNT}`)).json()
    .id as string;
  const as = (extension?: string) => ({ ...u.t.app.ctx(), ...(extension ? { extension } : {}) });

  expect(await productUploadFile(as('shower'), shared)).toBeNull();
  await drainJobs(u.t.app);
  const file = await productUploadFile(as('shower'), shared);
  expect(file?.type).toBe('image/png');
  expect(await new Response(file?.body).text()).toBe('redacted:pic');

  expect(await productUploadFile(as('bare'), shared)).toBeNull();
  expect(await productUploadFile(as(), shared)).toBeNull();
  expect(await productUploadFile(as('shower'), own)).toBeNull();
  await u.t.app.orm.em
    .fork()
    .execute("update uploads set delete_after = now() - interval '1 second' where id = ?", [
      shared,
    ]);
  expect(await productUploadFile(as('shower'), shared)).toBeNull();
});
