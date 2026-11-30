// Test-only: a made-up module with routes for keys to reach, a stand-in for the AI gateway's
// routes, a stand-in for the rules, and the people who make keys. Made-up IDs only.
import { route, zId } from '@buffcore/contracts';
import { API_KEY_HEADER, GATEWAY_PATH } from '@buffcore/contracts/connect';
import { uuidv7 } from '@buffcore/db';
import {
  type Actor,
  type App,
  defineModule,
  handle,
  RULE_STEP,
  type RuleStep,
  throughDoor,
} from '@buffcore/server';
import { actAs } from '@buffcore/server/testing';
import { z } from 'zod';
import { Operator } from '../../identity/entities.ts';
import { gatewayKeyOf } from '../key-auth.ts';

export const OWNER = uuidv7();
export const SUPPORT = uuidv7();
export const ITEM = uuidv7();

export const owner = actAs({ kind: 'operator', id: OWNER, roles: ['owner'] });
export const support = actAs({ kind: 'operator', id: SUPPORT, roles: ['support'] });
export const withKey = (key: string) => ({ [API_KEY_HEADER]: key });
export const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

/** Who the server thinks is calling. */
const Caller = z.object({
  kind: z.string(),
  id: z.string(),
  roles: z.array(z.string()).optional(),
  via: z.string().optional(),
  credentialId: z.string().optional(),
});
const caller = (actor: Actor | null) => ({
  kind: actor?.kind ?? 'none',
  id: actor?.id ?? '',
  ...(actor?.roles ? { roles: [...actor.roles] } : {}),
  ...(actor?.via ? { via: actor.via } : {}),
  ...(actor?.credentialId ? { credentialId: actor.credentialId } : {}),
});

/** An offered read for support. */
export const listBooks = route({
  method: 'GET',
  path: '/v1/admin/books',
  response: Caller,
  roles: ['support'],
  name: 'list_books',
  mcp: true,
});
/** An offered read for content. */
const listShelves = route({
  method: 'GET',
  path: '/v1/admin/shelves',
  response: Caller,
  roles: ['content'],
  name: 'list_shelves',
  mcp: true,
});
/** An offered read for anyone signed in. */
const myBooks = route({
  method: 'GET',
  path: '/v1/books/mine',
  response: Caller,
  name: 'list_my_books',
  mcp: true,
});
/** An offered read for anyone at all. */
const openBooks = route({
  method: 'GET',
  path: '/v1/books/open',
  response: Caller,
  access: 'public',
  name: 'list_open_books',
  mcp: true,
});
/** An offered action: through a door, it waits for a person. */
const lendBook = route({
  method: 'POST',
  path: '/v1/admin/books/:bookId/lend',
  params: z.object({ bookId: zId }),
  response: z.object({ ok: z.literal(true) }),
  roles: ['support'],
  name: 'lend_book',
  action: { risk: 'low' },
  mcp: true,
});

export const shelf = defineModule({
  key: 'shelf',
  description: 'Books, for testing keys.',
  routes: [
    handle(listBooks, async (_req, ctx) => caller(ctx.actor)),
    handle(listShelves, async (_req, ctx) => caller(ctx.actor)),
    handle(myBooks, async (_req, ctx) => caller(ctx.actor)),
    handle(openBooks, async (_req, ctx) => caller(ctx.actor)),
    handle(lendBook, async () => ({ ok: true as const })),
  ],
  // A stand-in for the gateway's own routes (S33's), and a route with a careless error message.
  plugin: async (fastify) => {
    fastify.get(`${GATEWAY_PATH}/models`, async (request, reply) => {
      const key = gatewayKeyOf(request.ctx.actor);
      return key ? { key } : reply.status(401).send({ error: { code: 'invalid_api_key' } });
    });
    fastify.get(`${GATEWAY_PATH}/boom`, async (request) => {
      throw new Error(`The model refused ${request.headers.authorization}`);
    });
    fastify.get('/v1/books/boom', async (request) => {
      throw new Error(`The catalog refused ${request.headers[API_KEY_HEADER]}`);
    });
  },
});

/** A stand-in for the rules, as they are by default: every machine's call waits for a person. */
const waits: RuleStep = async (ctx) =>
  throughDoor(ctx.actor) ? { waiting: { itemId: ITEM, displayId: 'D-1' } } : null;
export const rules = defineModule({
  key: 'rules',
  description: 'Rules, for testing keys: machines wait.',
  contributes: [{ to: RULE_STEP, answer: waits }],
});

/** The operators who make keys: an Owner and a support operator. */
export async function seedOperators(app: App): Promise<void> {
  const em = app.orm.em.fork();
  em.create(Operator, { userId: OWNER, roles: ['owner'] });
  em.create(Operator, { userId: SUPPORT, roles: ['support'] });
  await em.flush();
}

/** Change an operator, as the Owner would in Admin › Operators. */
export async function setOperator(
  app: App,
  userId: string,
  changes: { roles?: string[]; status?: 'active' | 'disabled' },
): Promise<void> {
  await app.orm.em.fork().nativeUpdate(Operator, { userId }, changes);
}
