import { reachable } from '@buffcore/modules/connect';
import { findPeople } from '@buffcore/modules/identity';
import { notify } from '@buffcore/modules/notifications';
import { type Ctx, handle, isAppError, pageOf } from '@buffcore/server';
import { emailMembers, listAnswers } from './contract.ts';
import { IntakeAnswer } from './entity.ts';
import { CAMPAIGN } from './send.ts';

async function eligible(ctx: Ctx, recipients: string[]) {
  const rows = await ctx.em.find(IntakeAnswer, { userId: { $in: [...new Set(recipients)] } });
  const agreed = new Set<string>();
  for (const row of rows) {
    // Discovery checks current account membership, personal consent and withdrawals.
    const result = await reachable(ctx, row.accountId, row.userId).catch((error: unknown) => {
      if (isAppError(error) && error.code === 'not_found') return null;
      throw error;
    });
    if (result?.channels.includes('email')) agreed.add(row.userId);
  }
  return [...agreed];
}

export const routes = [
  handle(listAnswers, async ({ query }, ctx) => {
    const rows = await ctx.em.find(
      IntakeAnswer,
      {
        ...(query.frequency ? { frequency: query.frequency } : {}),
        ...(query.cursor ? { id: { $lt: query.cursor } } : {}),
      },
      { orderBy: { id: 'desc' }, limit: query.limit + 1 },
    );
    const people = new Map(
      (
        await findPeople(
          ctx.em,
          rows.map((r) => r.userId),
        )
      ).map((p) => [p.id, p]),
    );
    const answers = rows.flatMap((r) => {
      const person = people.get(r.userId);
      return person
        ? [{ ...r, intakeMemberName: person.name, intakeMemberAddress: person.email }]
        : [];
    });
    return { ...pageOf(answers, query.limit), question: ctx.t('intake.question') };
  }),
  handle(
    emailMembers,
    async ({ body }, ctx) => {
      const reached: string[] = [];
      for (const id of await eligible(ctx, body.recipients)) {
        const notifications = await notify(
          ctx,
          CAMPAIGN,
          { kind: 'member', id },
          { subject: body.subject, message: body.message },
        );
        if (notifications.length) reached.push(id);
      }
      return { reached };
    },
    {
      describe: async (_input, ctx) => ({ effects: [ctx.t('intake.effects.email')], undo: null }),
    },
  ),
];
