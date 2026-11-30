// Test-only: a made-up module with actions for machines and agents to call (one per kind of
// dial), the purposes of its agents, and the app around them. Made-up IDs and names only.
import { ok, route, zId } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { type Actor, type App, defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { z } from 'zod';
import { aiModule } from '../../ai/manifest.ts';
import audit from '../../audit/manifest.ts';
import { connectModule } from '../../connect/manifest.ts';
import { closeAuth } from '../../identity/auth.ts';
import { Operator } from '../../identity/entities.ts';
import { identityModule } from '../../identity/manifest.ts';
import { inboxModule } from '../../inbox/manifest.ts';
import rules from '../../rules/manifest.ts';
import { automationModule } from '../manifest.ts';

export const OWNER = uuidv7();
export const SUPPORT = uuidv7();
export const CLIENT = uuidv7();

export const ownerActor: Actor = { kind: 'operator', id: OWNER, roles: ['owner'] };
export const owner = actAs(ownerActor);
export const support = actAs({ kind: 'operator', id: SUPPORT, roles: ['support'] });
/** An MCP client acting for the Owner. */
export const mcp = actAs({ ...ownerActor, via: 'mcp', credentialId: CLIENT });

/** What the actions did, and as whom. */
export const ran: string[] = [];

/** A low-risk action: Ask first by default. It fails for the reader "nobody". */
export const lendBook = route({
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
/** A high-risk action: Draft by default, so a person may edit its text. */
export const sendNote = route({
  method: 'POST',
  path: '/v1/admin/readers/:profileId/note',
  params: z.object({ profileId: zId }),
  body: z.object({ text: z.string().min(1).max(200) }),
  response: ok,
  roles: ['support'],
  name: 'send_note',
  action: { risk: 'high' },
  mcp: true,
  description: 'Send a reader a note.',
});
/** An always-human action with no path parameters. */
export const closeDesk = route({
  method: 'POST',
  path: '/v1/admin/desk/close',
  response: ok,
  roles: ['owner'],
  name: 'close_desk',
  action: { risk: 'high', alwaysHuman: true },
  mcp: true,
});
/** An offered action that carries contact details: closed to machines unless the product lets them out. */
export const copyContacts = route({
  method: 'POST',
  path: '/v1/admin/readers/copy',
  response: ok,
  roles: ['support'],
  name: 'copy_contacts',
  action: { risk: 'low' },
  mcp: true,
  carries: ['contact'],
});
/** An action machines never reach. */
const burnBook = route({
  method: 'POST',
  path: '/v1/admin/books/:bookId/burn',
  params: z.object({ bookId: zId }),
  response: ok,
  roles: ['owner'],
  name: 'burn_book',
  action: { risk: 'high', alwaysHuman: true },
});

export const desk = defineModule({
  key: 'desk',
  description: 'A lending desk, for testing dials and drafts.',
  routes: [
    handle(
      lendBook,
      async ({ body }, ctx) => {
        if (body.to === 'nobody') throw new Error('Nobody can borrow a book');
        ran.push(`lend to ${body.to} as ${ctx.actor?.kind}:${ctx.actor?.id}`);
        return { ok: true };
      },
      {
        describe: async ({ body }, ctx) => ({
          effects: [ctx.t('desk.effects.lend', { to: body.to })],
          undo: ctx.t('desk.undo.lend', { to: body.to }),
        }),
      },
    ),
    handle(sendNote, async ({ body }, ctx) => {
      ran.push(`note "${body.text}" as ${ctx.actor?.kind}:${ctx.actor?.id}`);
      return { ok: true };
    }),
    handle(closeDesk, async (_req, ctx) => {
      ran.push(`close as ${ctx.actor?.kind}:${ctx.actor?.id}`);
      return { ok: true };
    }),
    handle(copyContacts, async () => ({ ok: true })),
    handle(burnBook, async () => ({ ok: true })),
  ],
  purposes: [
    { key: 'desk.helper', class: 'authoring', kind: 'call', instructions: { v1: 'Help.' } },
    { key: 'desk.trusted', class: 'trusted', kind: 'call', instructions: { v1: 'Help.' } },
  ],
  catalog: {
    en: {
      'desk.actions.lend_book': 'Lend a book',
      'desk.effects.lend': 'Lends the book to {to}.',
      'desk.undo.lend': 'Ask {to} for it back.',
    },
    es: {
      'desk.actions.lend_book': 'Prestar un libro',
      'desk.effects.lend': 'Presta el libro a {to}.',
      'desk.undo.lend': 'Pídele el libro a {to}.',
    },
  },
});

const MODEL = 'claude-haiku-5-5';
const profile = {
  runtime: 'direct',
  candidates: [{ provider: 'anthropic', model: MODEL }],
  instructions: 'v1',
  limits: { maxOutputTokens: 400, timeoutMs: 4000 },
} as const;

/** The desk's agents' calls: each fixture asks for one action, chosen by the input's `ask`. */
const ai = aiModule({
  classes: {
    authoring: { providers: ['anthropic'] },
    trusted: { providers: ['anthropic'], receives: ['contact'] },
  },
  profiles: { 'desk.helper': profile, 'desk.trusted': profile },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'desk.helper': [
      {
        when: { ask: 'lend' },
        toolCalls: [
          {
            tool: 'desk_lend_book',
            input: {
              params: { bookId: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d' },
              body: { to: 'Ada' },
              rule: { playbook: 'Lending', text: 'Lend to members for two weeks.' },
            },
          },
        ],
        output: 'A person will approve the loan.',
      },
      {
        when: { ask: 'close' },
        toolCalls: [{ tool: 'desk_close_desk', input: {} }],
        output: 'Asked to close the desk.',
      },
    ],
    'desk.trusted': [
      {
        toolCalls: [{ tool: 'desk_copy_contacts', input: {} }],
        output: 'Asked to copy the contacts.',
      },
    ],
  },
});

/** The app: identity, the audit log, the inbox, rules, AI, API keys, automation (its migration last) and the desk. */
export async function deskApp(allowOut: string[] = []): Promise<TestApp> {
  const t = await createTestApp({
    modules: [
      identityModule({ roles: ['support'] }),
      audit,
      inboxModule(),
      rules,
      ai,
      connectModule(),
      automationModule({ classes: { 'ops.weekly_summary': '', 'support.draft_reply': '' } }),
      desk,
    ],
    product: {
      buffcore: '0.6.0',
      features: ['ai', 'automation', 'api-keys'],
      connect: { allowOut },
    },
  });
  await seedOperators(t.app);
  return t;
}

async function seedOperators(app: App): Promise<void> {
  const em = app.orm.em.fork();
  em.create(Operator, { userId: OWNER, roles: ['owner'] });
  em.create(Operator, { userId: SUPPORT, roles: ['support'] });
  await em.flush();
}

/** A desk app for one test only, closed after it, so fewer pools hold the shared Postgres open. */
export async function withDesk<T>(allowOut: string[], use: (t: TestApp) => Promise<T>): Promise<T> {
  const t = await deskApp(allowOut);
  try {
    return await use(t);
  } finally {
    await closeAuth(t.app);
    await t.close();
  }
}
