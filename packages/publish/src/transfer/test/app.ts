// Test-only: a product with publish, two record kinds (`doc` under /docs with two fields, `page`
// anywhere), a block of a piece's own (`note`, with no Markdown form), and a writer and an editor.
// Made-up IDs.

import { defineProduct } from '@buffcore/config';
import type { BlockDefinition } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { Operator, User } from '@buffcore/modules/identity';
import { actAs, createProductTestApp, MINIMAL, type TestApp } from '@buffcore/modules/testing';
import { type Actor, BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { expect } from 'vitest';
import { z } from 'zod';
import { addBlocks } from '../../blocks/registry.ts';
import { recordKind } from '../../records/kinds.ts';
import publish from '../../server.ts';

const product = defineProduct({
  name: 'Pages',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const note: BlockDefinition = {
  type: 'note',
  version: 1,
  settings: z.object({ tone: z.enum(['info', 'warn']), text: z.string() }).strict(),
};

const piece = defineModule({
  key: 'guides',
  description: 'Test-only: two record kinds and a block.',
  contributes: [
    ...recordKind({
      kind: 'doc',
      layout: 'docs',
      pathPrefix: '/docs',
      fields: {
        order: z.number().int().optional(),
        tags: z.array(z.string()).optional(),
      },
    }),
    ...recordKind({ kind: 'page', layout: 'site', fields: {} }),
    addBlocks(note),
  ],
});

const PEOPLE = {
  writer: { id: '01900000-0000-7000-8000-0000000000b1', email: 'writer@example.test' },
  editor: { id: '01900000-0000-7000-8000-0000000000b2', email: 'editor@example.test' },
} as const;

export async function createApp(): Promise<TestApp> {
  const t = await createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, piece],
  });
  const em = t.app.orm.em.fork();
  const now = new Date();
  for (const [role, person] of Object.entries(PEOPLE)) {
    em.create(User, { ...person, name: role, emailVerified: true, createdAt: now, updatedAt: now });
    em.create(Operator, { userId: person.id, roles: [role] });
  }
  await em.flush();
  return t;
}

const as = (id: string, roles: string[]): Actor => ({ kind: 'operator', id, roles });
export const writer = as(PEOPLE.writer.id, ['writer']);
export const editor = as(PEOPLE.editor.id, ['editor']);
export const owner = as(MINIMAL.owner.id, ['owner']);

/** Calls to publish's routes on one app, as someone. */
export function callsOn(t: TestApp) {
  const call = (actor: Actor, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    t.server.inject({
      method,
      url: `/v1/admin/ext/publish${url}`,
      headers: actAs(actor),
      ...(payload ? { payload } : {}),
    });
  const exported = async (query: string, actor: Actor = writer) => {
    const res = await call(actor, 'GET', `/export?${query}`);
    expect(res.statusCode).toBe(200);
    return res.json() as { count: number; files: { name: string; text: string }[] };
  };
  const imported = async (payload: object, actor: Actor = editor) => {
    const res = await call(actor, 'POST', '/import', payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as {
      confirmed: boolean;
      counts: Record<string, number>;
      records: {
        ref: string;
        outcome: string;
        itemId: string | null;
        fingerprint: string | null;
        reason: { code: string; message: string; details?: Record<string, unknown> } | null;
      }[];
    };
  };
  /** A dry run, then confirm with its fingerprints. */
  const importBoth = async (payload: object, actor: Actor = editor) => {
    const dry = await imported(payload, actor);
    const fingerprints = Object.fromEntries(
      dry.records.filter((r) => r.fingerprint).map((r) => [r.ref, r.fingerprint]),
    );
    return { dry, done: await imported({ ...payload, confirm: true, fingerprints }, actor) };
  };
  return { call, exported, imported, importBoth };
}
