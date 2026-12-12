// A check before publish (the seam): a product's answer to "may this draft go live?". Each check
// runs inside the publish's own transaction, with the record locked, so it sees exactly what will
// go live; a person's publish, a machine's and the schedule's all meet it. A check can only
// refuse: it runs in a savepoint that is always rolled back, so nothing it writes stays, and a
// publish it starts itself is undone with it.
import type { RecordContent } from '@buffcore/contracts/content';
import { AppError, type Ctx, registry } from '@buffcore/server';

/** The draft about to go live, and the version it replaces. */
export interface PublishCheckInput {
  itemId: string;
  kind: string;
  locale: string;
  /** The draft's content: title, path, summary, fields and body. */
  content: RecordContent;
  /** The live version's content, or null on a first publish (or after a take down). */
  live: RecordContent | null;
}

/**
 * A check: nothing to let the publish go on, or the reason to refuse, as a message key in the
 * product's catalog (`example.errors.needsSummary`), shown to the editor in their language.
 */
export type PublishCheck = (
  ctx: Ctx,
  record: PublishCheckInput,
) => Promise<string | null | undefined>;

/** The checks before publish, by a key of the adder's choosing (`<key>.<name>`). */
export const publishChecks = registry<PublishCheck>('publish.checks');

/** A check refused the publish: `messageKey` is its reason; `details.check` names the check. */
export const publishRefused = (check: string, reason: string) =>
  new AppError({ code: 'publish_refused', status: 409, messageKey: reason }, { check });

/** Thrown to roll a check's savepoint back. */
const UNDO = Symbol('undo');

/**
 * Run every check, in composition order, inside `ctx`'s transaction (publish's, with the record
 * locked). Each gets its own copy of the input and a savepoint that is rolled back; the first
 * reason refuses the publish. An error a check throws refuses it too.
 */
export async function runPublishChecks(ctx: Ctx, input: PublishCheckInput): Promise<void> {
  for (const [name, check] of publishChecks.entries(ctx.app)) {
    let reason: string | null | undefined = null;
    try {
      await ctx.em.transactional(
        async (em) => {
          reason = await check({ ...ctx, em }, structuredClone(input));
          throw UNDO;
        },
        { propagation: 'nested', clear: true },
      );
    } catch (error) {
      if (error !== UNDO) throw error;
    }
    if (reason) throw publishRefused(name, reason);
  }
}
