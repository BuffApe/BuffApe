// AI › Profiles on the server: every purpose with its published version, a purpose's history, and
// its one draft (read, save, discard). Comparisons are in replay.ts and comparison.ts; publish and
// roll back in publish.ts.
import type {
  DraftChange,
  ProfileDraftPage,
  ProfileHistory,
  ProfileVersion,
  PurposeRow,
  ProfileSpec as SpecBody,
} from '@buffcore/contracts/ai';
import { type Ctx, notFound } from '@buffcore/server';
import { catalogFor } from './catalog.ts';
import { replaySummary } from './comparison.ts';
import { aiConfig, type ProfileSpec } from './config.ts';
import { AiProfile } from './entities.ts';
import {
  canonical,
  classOf,
  draftRow,
  lockPurpose,
  type ProfileRow,
  publishedRow,
  purposeOf,
  STARTING,
  specOf,
} from './profiles.ts';

export function toVersion(row: ProfileRow): ProfileVersion {
  const draft = row.state === 'draft';
  return {
    runtime: row.runtime,
    candidates: row.candidates,
    choose: row.choose,
    instructions: row.instructions,
    limits: row.limits,
    version: row.versionNo,
    state: row.state,
    // A draft: when it was started, and by whom. Else when it was last published, and by whom.
    at: ((!draft && row.publishedAt) || row.createdAt).toISOString(),
    by: (draft ? row.createdBy : row.publishedBy === STARTING ? null : row.publishedBy) ?? null,
  };
}

/** What the draft changed since the published version. */
export function changesOf(published: ProfileSpec, draft: ProfileSpec): DraftChange[] {
  const fields = ['runtime', 'candidates', 'choose', 'instructions', 'limits'] as const;
  return fields.filter((f) => canonical(published[f]) !== canonical(draft[f]));
}

export async function listProfiles(ctx: Ctx): Promise<{ items: PurposeRow[] }> {
  const config = aiConfig(ctx.app);
  const drafts = await ctx.app.orm.em.fork().find(AiProfile, { state: 'draft' });
  const purposes = ctx.app.modules
    .flatMap((m) => m.purposes ?? [])
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  const items: PurposeRow[] = [];
  for (const purpose of purposes) {
    const published = await publishedRow(ctx, config, purpose);
    const cls = classOf(config, purpose);
    items.push({
      purpose: purpose.key,
      kind: purpose.kind,
      class: cls.key,
      personal: cls.personal,
      published: published && toVersion(published),
      hasDraft: drafts.some((d) => d.purpose === purpose.key),
    });
  }
  return { items };
}

/** The draft first, then by when each version was last published, newest first. */
const newestFirst = (a: ProfileRow, b: ProfileRow) =>
  Number(b.state === 'draft') - Number(a.state === 'draft') ||
  (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0) ||
  b.versionNo - a.versionNo;

export async function profileHistory(ctx: Ctx, key: string): Promise<ProfileHistory> {
  const config = aiConfig(ctx.app);
  const purpose = purposeOf(ctx, key);
  await publishedRow(ctx, config, purpose);
  const rows = await ctx.app.orm.em.fork().find(AiProfile, { purpose: key });
  return {
    purpose: key,
    kind: purpose.kind,
    class: classOf(config, purpose),
    versions: rows.sort(newestFirst).map(toVersion),
  };
}

export async function draftPage(ctx: Ctx, key: string): Promise<ProfileDraftPage> {
  const config = aiConfig(ctx.app);
  const purpose = purposeOf(ctx, key);
  const published = await publishedRow(ctx, config, purpose);
  const draft = await draftRow(ctx, key);
  if (!published || !draft) throw notFound();
  return {
    draft: {
      purpose: key,
      kind: purpose.kind,
      class: classOf(config, purpose),
      published: toVersion(published),
      draft: toVersion(draft),
      changes: changesOf(specOf(published), specOf(draft)),
      replay: draft.replay ? await replaySummary(ctx, draft, draft.replay) : null,
    },
    catalog: await catalogFor(ctx, config, purpose),
    instructionVersions: Object.keys(purpose.instructions ?? {}),
  };
}

/**
 * Write the purpose's one draft: replace it, or start one after its highest version. A change
 * clears its comparison. Runtime, providers and models are checked when it is compared or
 * published (`profileProblems`), so a draft may wait half done.
 */
export async function saveDraft(ctx: Ctx, key: string, body: SpecBody): Promise<ProfileDraftPage> {
  const purpose = purposeOf(ctx, key);
  if (!(await publishedRow(ctx, aiConfig(ctx.app), purpose))) throw notFound();
  const spec = body as Pick<ProfileRow, keyof SpecBody>;
  await ctx.app.orm.em.fork().transactional(async (em) => {
    await lockPurpose(em, key);
    const draft = await em.findOne(AiProfile, { purpose: key, state: 'draft' });
    if (draft) {
      if (canonical(specOf(draft)) !== canonical(body)) em.assign(draft, { ...spec, replay: null });
    } else {
      const [top] = await em.execute<{ n: number | null }[]>(
        'select max(version_no) as n from ai_profiles where purpose = ?',
        [key],
      );
      em.create(AiProfile, {
        ...spec,
        purpose: key,
        versionNo: Number(top?.n ?? 0) + 1,
        state: 'draft',
        createdBy: ctx.actor?.id ?? 'system',
        publishedBy: null,
        publishedAt: null,
        replay: null,
      });
    }
    await em.flush();
  });
  return draftPage(ctx, key);
}

export async function discardDraft(ctx: Ctx, key: string): Promise<{ ok: true }> {
  purposeOf(ctx, key);
  const deleted = await ctx.app.orm.em.fork().transactional(async (em) => {
    await lockPurpose(em, key);
    return em.nativeDelete(AiProfile, { purpose: key, state: 'draft' });
  });
  if (deleted === 0) throw notFound();
  return { ok: true };
}
