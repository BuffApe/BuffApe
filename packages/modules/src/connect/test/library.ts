// Test-only: the app an MCP client connects to over a real socket. A made-up library module with
// offered reads for two roles, an offered action, a read whose path parameter is any text, and an
// action no machine reaches; the real identity, audit, inbox, AI, connect and automation modules,
// with one playbook. Made-up people, IDs and words only.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ok, route, zId } from '@buffcore/contracts';
import { runSeeds } from '@buffcore/db';
import { defineModule, handle } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { z } from 'zod';
import { aiModule } from '../../ai/manifest.ts';
import audit from '../../audit/manifest.ts';
import { automationModule } from '../../automation/manifest.ts';
import { closeAuth } from '../../identity/auth.ts';
import { identityModule } from '../../identity/manifest.ts';
import { inboxModule } from '../../inbox/manifest.ts';
import { defaultRules } from '../../rules/index.ts';
import rules from '../../rules/manifest.ts';
import { connectModule } from '../manifest.ts';

/** What the library's actions did, and as whom. */
export const ran: string[] = [];

export const PLAYBOOK = '# Support\n\nAnswer within a day. Never promise a refund.\n';

const Caller = z.object({
  kind: z.string(),
  id: z.string(),
  roles: z.array(z.string()).optional(),
  via: z.string().optional(),
  credentialId: z.string().optional(),
  title: z.string().optional(),
});

const listBooks = route({
  method: 'GET',
  path: '/v1/admin/books',
  query: z.object({ title: z.string().optional() }),
  response: Caller,
  roles: ['support'],
  name: 'list_books',
  mcp: true,
  description: 'The books on the shelves, with who is asking.',
});
const listShelves = route({
  method: 'GET',
  path: '/v1/admin/shelves',
  response: Caller,
  roles: ['content'],
  name: 'list_shelves',
  mcp: true,
  description: 'The shelves, for the content team.',
});
const readNote = route({
  method: 'GET',
  path: '/v1/admin/books/notes/:name',
  params: z.object({ name: z.string() }),
  response: z.object({ name: z.string() }),
  roles: ['support'],
  name: 'read_note',
  mcp: true,
  description: 'A note about the books, by its name.',
});
const lendBook = route({
  method: 'POST',
  path: '/v1/admin/books/:bookId/lend',
  params: z.object({ bookId: zId }),
  body: z.object({ to: z.string().trim().min(2) }),
  response: ok,
  roles: ['support'],
  name: 'lend_book',
  action: { risk: 'low' },
  mcp: true,
  description: 'Lend a book to a reader.',
});
/** A fine: the library's default rules run one up to 100 at once, and hold a larger one for an Owner. */
const fineReader = route({
  method: 'POST',
  path: '/v1/admin/readers/:readerId/fine',
  params: z.object({ readerId: zId }),
  body: z.object({ amount: z.number().int().min(1) }),
  response: ok,
  roles: ['support'],
  name: 'fine_reader',
  action: { risk: 'high' },
  mcp: true,
  description: 'Fine a reader for a late book.',
});
const burnBook = route({
  method: 'POST',
  path: '/v1/admin/books/:bookId/burn',
  params: z.object({ bookId: zId }),
  response: ok,
  roles: ['owner'],
  name: 'burn_book',
  action: { risk: 'high', alwaysHuman: true },
});

const library = defineModule({
  key: 'library',
  description: 'A lending library, for testing the MCP server.',
  routes: [
    handle(listBooks, async ({ query }, ctx) => ({
      kind: ctx.actor?.kind ?? 'none',
      id: ctx.actor?.id ?? '',
      ...(ctx.actor?.roles ? { roles: [...ctx.actor.roles] } : {}),
      ...(ctx.actor?.via ? { via: ctx.actor.via } : {}),
      ...(ctx.actor?.credentialId ? { credentialId: ctx.actor.credentialId } : {}),
      ...(query.title ? { title: query.title } : {}),
    })),
    handle(listShelves, async (_req, ctx) => ({ kind: ctx.actor?.kind ?? '', id: '' })),
    handle(readNote, async ({ params }) => ({ name: params.name })),
    handle(
      lendBook,
      async ({ body }, ctx) => {
        ran.push(`lend to ${body.to} as ${ctx.actor?.id}`);
        return { ok: true };
      },
      {
        describe: async ({ body }) => ({ effects: [`Lends the book to ${body.to}.`], undo: null }),
      },
    ),
    handle(fineReader, async ({ body }, ctx) => {
      ran.push(`fine ${body.amount} as ${ctx.actor?.id}`);
      return { ok: true };
    }),
    handle(burnBook, async (_req, ctx) => {
      ran.push(`burn as ${ctx.actor?.id}`);
      return { ok: true };
    }),
  ],
  contributes: [
    defaultRules.add(
      {
        action: 'library.fine_reader',
        when: [['body.amount', '>', 100]],
        do: 'approve',
        approvers: ['owner'],
      },
      { action: 'library.fine_reader', do: 'run' },
    ),
  ],
  catalog: {
    en: { 'library.actions.lend_book': 'Lend a book' },
    es: { 'library.actions.lend_book': 'Prestar un libro' },
  },
});

/** A port no one is listening on, for the app's own address. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  if (!address || typeof address === 'string') throw new Error('no port');
  return address.port;
}

export interface LibraryApp extends TestApp {
  /** The app's address, as its metadata names it: `http://127.0.0.1:<port>`. */
  api: string;
}

/** The app, seeded (an Owner and a member), listening on a port of its own. */
export async function libraryApp(): Promise<LibraryApp> {
  const port = await freePort();
  const api = `http://127.0.0.1:${port}`;
  const playbooksDir = await mkdtemp(join(tmpdir(), 'mcp-playbooks-'));
  await writeFile(join(playbooksDir, 'support.md'), PLAYBOOK);
  const t = await createTestApp({
    modules: [
      identityModule({ roles: ['support', 'content'] }),
      audit,
      inboxModule(),
      rules,
      aiModule({ classes: { internal: { providers: ['anthropic'] } }, profiles: {} }),
      connectModule(),
      automationModule({
        classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
        playbooksDir,
      }),
      library,
    ],
    product: { buffcore: '0.6.0', features: ['ai', 'automation', 'mcp-server', 'api-keys'] },
    env: { APE_API_URL: api },
  });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  await t.server.listen({ port, host: '127.0.0.1' });
  return {
    ...t,
    api,
    async close() {
      await closeAuth(t.app);
      await t.close();
      await rm(playbooksDir, { recursive: true, force: true });
    },
  };
}
