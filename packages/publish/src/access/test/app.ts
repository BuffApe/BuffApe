// Test-only: the records' test product with machine doors and automation on, and publish composed
// with its access routes and roles. Made-up IDs.

import { defineProduct } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import { Operator, User } from '@buffcore/modules/identity';
import { createProductTestApp, MINIMAL, type TestApp } from '@buffcore/modules/testing';
import { type Actor, BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { recordKind } from '../../records/kinds.ts';
import publish from '../../server.ts';

const product = defineProduct({
  name: 'Pages',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['ai', 'automation', 'api-keys', 'mcp-server'],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const piece = defineModule({
  key: 'guides',
  description: 'Test-only: a record kind.',
  contributes: [...recordKind({ kind: 'doc', layout: 'docs', pathPrefix: '/docs', fields: {} })],
});

const profile = {
  runtime: 'direct',
  candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 5000 },
} as const;

/** Three people, each an operator with one role. */
const PEOPLE = {
  writer: { id: '01900000-0000-7000-8000-0000000000a1', email: 'writer@example.test' },
  editor: { id: '01900000-0000-7000-8000-0000000000a2', email: 'editor@example.test' },
} as const;

export async function createApp(): Promise<TestApp> {
  const t = await createProductTestApp({
    product,
    modules: [
      ...buffcoreModules(product, {
        ai: {
          classes: { internal: { providers: ['anthropic'] } },
          profiles: { 'ops.weekly_summary': profile, 'support.draft_reply': profile },
        },
        automation: {
          classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
        },
      }),
      publish,
      piece,
    ],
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

/** An MCP client acting for the person, carrying only their roles. */
export const viaMcp = (actor: Actor): Actor => ({ ...actor, via: 'mcp', credentialId: CLIENT });

/** An API key carrying these roles. */
export const apiKey = (roles: string[]): Actor => ({
  kind: 'client',
  id: KEY,
  roles,
  via: 'api-key',
  credentialId: KEY,
});

export const CLIENT = '01900000-0000-7000-8000-00000000c11e';
export const KEY = '01900000-0000-7000-8000-0000000000ae';

/** A doc's create body. */
export const doc = (path: string) => ({
  kind: 'doc',
  locale: 'en',
  content: { title: `Title of ${path}`, path, fields: {}, body: [] },
});
