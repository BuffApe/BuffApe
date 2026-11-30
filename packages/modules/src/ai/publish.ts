// Publish and roll back: Owner actions, always a person's, audited by the server with who did them.
// New calls use the version published; calls already running finish on theirs.
import type { ProfileHistory } from '@buffcore/contracts/ai';
import type { EntityManager } from '@buffcore/db';
import { type Ctx, notFound } from '@buffcore/server';
import { closeCapAlert } from './cap-alert.ts';
import { aiConfig, profileProblems } from './config.ts';
import { changesOf, profileHistory } from './drafts.ts';
import { AiProfile } from './entities.ts';
import { draftUnchanged, profileRefused, replayNeeded, rollBackStale } from './errors.ts';
import { lockPurpose, type ProfileRow, publishedRow, purposeOf, specOf } from './profiles.ts';

/** Every change but limits needs a comparison before it is published. */
const NEEDS_REPLAY = ['runtime', 'candidates', 'choose', 'instructions'];

/** Refused when the version can't run for the purpose here, as a call would be (`refused`). */
function refuseProblems(ctx: Ctx, row: ProfileRow): void {
  const purpose = purposeOf(ctx, row.purpose);
  const problems = profileProblems(ctx.app, aiConfig(ctx.app), purpose, specOf(row));
  if (problems.length > 0) throw profileRefused(problems);
}

/**
 * Puts `next` live in place of `live`, which becomes previous, as the person who acted. A new
 * version closes the purpose's cap alert; still capped, its next call opens another.
 */
async function putLive(ctx: Ctx, em: EntityManager, live: ProfileRow, next: ProfileRow) {
  em.assign(live, { state: 'previous' });
  em.assign(next, {
    state: 'published',
    publishedBy: ctx.actor?.id ?? 'system',
    publishedAt: new Date(),
  });
  await em.flush();
  await closeCapAlert(em, live.purpose, 'new_version');
}

/**
 * Publish the purpose's draft. Refused when a candidate can't run for the class here, when nothing
 * changed, or when the runtime, models, choice or instructions changed and the draft has no
 * finished comparison since its last change.
 */
export async function publishDraft(ctx: Ctx, key: string): Promise<ProfileHistory> {
  const purpose = purposeOf(ctx, key);
  await publishedRow(ctx, aiConfig(ctx.app), purpose);
  await ctx.app.orm.em.fork().transactional(async (em) => {
    await lockPurpose(em, key);
    const draft = await em.findOne(AiProfile, { purpose: key, state: 'draft' });
    const live = await em.findOne(AiProfile, { purpose: key, state: 'published' });
    if (!draft || !live) throw notFound();
    refuseProblems(ctx, draft);
    const changes = changesOf(specOf(live), specOf(draft));
    if (changes.length === 0) throw draftUnchanged;
    if (changes.some((c) => NEEDS_REPLAY.includes(c)) && draft.replay?.status !== 'done')
      throw replayNeeded;
    await putLive(ctx, em, live, draft);
  });
  return profileHistory(ctx, key);
}

/**
 * Publish again the version published before the current one (`version`, as the person saw it);
 * the current one becomes previous. Refused when that is no longer the version before, or it can
 * no longer run here (e.g. its provider is no longer cleared).
 */
export async function rollBack(ctx: Ctx, key: string, version: number): Promise<ProfileHistory> {
  purposeOf(ctx, key);
  await ctx.app.orm.em.fork().transactional(async (em) => {
    await lockPurpose(em, key);
    const live = await em.findOne(AiProfile, { purpose: key, state: 'published' });
    const before = await em.findOne(
      AiProfile,
      { purpose: key, state: 'previous' },
      { orderBy: { publishedAt: 'desc' } },
    );
    if (!live || !before || before.versionNo !== version) throw rollBackStale;
    refuseProblems(ctx, before);
    await putLive(ctx, em, live, before);
  });
  return profileHistory(ctx, key);
}
