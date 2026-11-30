// Test-only: a made-up module of a member's own routes for the user door to reach (one account's
// desk to read, a write no rule names, an always-human one), and a second account for the seeded
// member. Made-up IDs only.
import { ok, route, zId } from '@buffcore/contracts';
import { type App, callerAccountId, defineModule, forbidden, handle } from '@buffcore/server';
import { z } from 'zod';
import { Account, AccountMember } from '../../identity/entities.ts';
import { MINIMAL } from '../../identity/seeds.ts';

/** The seeded member's second account. */
export const HOME = '01928c6e-0000-7000-8000-0000000d0e51';

/** Who the server thinks is calling, and in which account. */
const Seen = z.object({
  kind: z.string(),
  id: z.string(),
  accountIds: z.array(z.string()),
  via: z.string().optional(),
  credentialId: z.string().optional(),
  accountId: z.string().nullable(),
});

const readDesk = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/desk',
  params: z.object({ accountId: zId }),
  response: Seen,
  name: 'read_desk',
  mcp: true,
});
const myDesk = route({
  method: 'GET',
  path: '/v1/desk',
  response: Seen,
  name: 'my_desk',
  mcp: true,
});
const readShelf = route({
  method: 'GET',
  path: '/v1/desk/shelf',
  response: Seen,
  name: 'read_shelf',
  mcp: true,
});
/** A read on a part of an account (the account itself): the rights step checks it. */
const peekDesk = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/desk/peek',
  params: z.object({ accountId: zId }),
  response: ok,
  part: { type: 'account', param: 'accountId' },
  name: 'peek_desk',
  mcp: true,
});
/** A write no rule names: through a door, it waits. */
const tidyDesk = route({
  method: 'POST',
  path: '/v1/desk/tidy',
  body: z.object({ shelf: z.string() }),
  response: ok,
  name: 'tidy_desk',
  action: { risk: 'low' },
  mcp: true,
});
/** Always a person's: through a door it waits, whatever a rule says. */
const shredDesk = route({
  method: 'POST',
  path: '/v1/desk/shred',
  response: ok,
  name: 'shred_desk',
  action: { risk: 'high', alwaysHuman: true },
  mcp: true,
});

/** What ran, as whom, in which account. */
export const ran: string[] = [];

export const desk = defineModule({
  key: 'desk',
  description: 'Desks, for testing the user door.',
  routes: [
    handle(readDesk, async ({ params }, ctx) => {
      if (!ctx.actor?.accountIds?.includes(params.accountId)) throw forbidden();
      return seen(ctx.actor, params.accountId);
    }),
    handle(myDesk, async (_req, ctx) => seen(ctx.actor, callerAccountId(ctx) ?? null)),
    handle(readShelf, async (_req, ctx) => seen(ctx.actor, callerAccountId(ctx) ?? null)),
    handle(peekDesk, async () => ({ ok: true as const })),
    handle(tidyDesk, async ({ body }, ctx) => {
      ran.push(
        `tidy ${body.shelf} as ${ctx.actor?.id} via ${ctx.actor?.via} in ${callerAccountId(ctx)}`,
      );
      return { ok: true as const };
    }),
    handle(shredDesk, async (_req, ctx) => {
      ran.push(`shred as ${ctx.actor?.id} via ${ctx.actor?.via} in ${callerAccountId(ctx)}`);
      return { ok: true as const };
    }),
  ],
  catalog: {
    en: { 'desk.actions.tidy_desk': 'Tidy the desk', 'desk.actions.shred_desk': 'Shred the desk' },
    es: {},
  },
});

function seen(actor: Parameters<typeof callerAccountId>[0]['actor'], accountId: string | null) {
  return {
    kind: actor?.kind ?? 'none',
    id: actor?.id ?? '',
    accountIds: [...(actor?.accountIds ?? [])],
    ...(actor?.via ? { via: actor.via } : {}),
    ...(actor?.credentialId ? { credentialId: actor.credentialId } : {}),
    accountId,
  };
}

/** The seeded member's second account, besides the minimal one. */
export async function seedHome(app: App): Promise<void> {
  const em = app.orm.em.fork();
  em.create(Account, { id: HOME, displayId: 'AC-HOME01', kind: 'household', defaultLocale: 'en' });
  em.create(AccountMember, {
    accountId: HOME,
    userId: MINIMAL.member.id,
    role: 'owner',
    isPrimary: false,
  });
  await em.flush();
}
