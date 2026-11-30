// `ape review`: the sets waiting for review and, in development only, a decision on one by the
// coordinating agent. Development reviews are delegated to it, so it never blocks on them.
// It is recorded as the agent, never as a person: the set's approver is
// `coordinator-agent`, and the audit log names it with `via: cli`. Production approvals stay
// human (the publish action is `alwaysHuman`).
import { listSets, publishSet, sendBack } from '@buffcore/modules/content';
import { type Ctx, isAppError } from '@buffcore/server';
import { developmentOnly, findRoot, loadEnv, openApp } from '../project.ts';
import { printJson } from './json.ts';

export const REVIEWER = { kind: 'agent', id: 'coordinator-agent' } as const;

type Decision = { action: 'approve'; note?: string } | { action: 'send-back'; note: string };
type ContentSet = Awaited<ReturnType<typeof publishSet>>;
type ContentSetRow = Awaited<ReturnType<typeof listSets>>['items'][number];

/** Open the product as the reviewing agent, run `work`, and close it again. */
async function asReviewer<T>(work: (ctx: Ctx) => Promise<T>): Promise<T> {
  const root = findRoot();
  developmentOnly(loadEnv(root), 'review');
  const app = await openApp(root);
  try {
    return await work(app.ctx({ actor: REVIEWER }));
  } catch (error) {
    // Say why in words (e.g. the set isn't waiting for review).
    if (isAppError(error)) throw new Error(app.i18n.t('en', error.messageKey));
    throw error;
  } finally {
    await app.close();
  }
}

/** What `ape review --json` prints: the sets waiting for review, newest first (AI_NATIVE.md). */
export interface ReviewListResult {
  ok: true;
  sets: ContentSetRow[];
}

/** What `ape review approve|send-back --json` prints: the set as the decision left it. */
export interface ReviewDecisionResult {
  ok: true;
  action: Decision['action'];
  set: ContentSet;
}

const waiting = (): Promise<ReviewListResult> =>
  asReviewer(async (ctx) => {
    const { items } = await listSets(ctx, { state: 'in_review', limit: 50 });
    return { ok: true, sets: items };
  });

/** `ape review [--json]`: every set waiting for review, newest first. */
export async function reviewList(options: { json?: boolean } = {}): Promise<void> {
  if (options.json) return printJson(waiting);
  const { sets } = await waiting();
  if (!sets.length) console.log('Nothing is waiting for review.');
  for (const set of sets) console.log(`${set.id}  ${set.kind}  ${set.title}`);
}

/** Decide one set as the agent, and audit it. */
const decided = (setId: string, decision: Decision): Promise<ReviewDecisionResult> =>
  asReviewer(async (ctx) => {
    const set =
      decision.action === 'approve'
        ? await publishSet(ctx, setId)
        : await sendBack(ctx, setId, decision.note);
    await ctx.app.hooks.call('server.audit', ctx, {
      action: decision.action === 'approve' ? 'content.publish_set' : 'content.send_back_set',
      objectType: 'set',
      objectId: setId,
      result: 'ok',
      detail: { via: 'cli', ...(decision.note ? { note: decision.note } : {}) },
    });
    return { ok: true, action: decision.action, set };
  });

/** `ape review approve|send-back <setId> [note] [--json]`: decide one set, audited as the agent. */
export async function reviewDecide(
  setId: string,
  decision: Decision,
  options: { json?: boolean } = {},
): Promise<void> {
  if (options.json) return printJson(() => decided(setId, decision));
  const { set } = await decided(setId, decision);
  console.log(
    decision.action === 'approve'
      ? `Approved and published "${set.title}".`
      : `Sent "${set.title}" back: ${decision.note}`,
  );
}
