import { AsyncLocalStorage } from 'node:async_hooks';
import { productionSetup } from '@buffcore/config';
import { type EntityManager, type InferEntity, uuidv7 } from '@buffcore/db';
import { type Ctx, notFound, type PurposeDef } from '@buffcore/server';
import type { AiConfig, ProfileSpec } from './config.ts';
import { AiProfile } from './entities.ts';

export type ProfileRow = InferEntity<typeof AiProfile>;
type Row = ProfileRow;

/** Who publishes a starting profile: the product's code. */
export const STARTING = 'starting profile';

export const specOf = (row: Row): ProfileSpec => ({
  runtime: row.runtime as ProfileSpec['runtime'],
  candidates: row.candidates as unknown as ProfileSpec['candidates'],
  choose: row.choose,
  instructions: row.instructions,
  limits: row.limits,
});

/** The profile as it is stored: `choose` is `listed` when the code leaves it out. */
const filled = (spec: ProfileSpec): ProfileSpec => ({ ...spec, choose: spec.choose ?? 'listed' });

/** JSON with sorted keys: a profile read back from `jsonb` compares equal to the one in code. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );

const same = (row: Row, spec: ProfileSpec) => canonical(specOf(row)) === canonical(filled(spec));

/**
 * Whether the code's starting profile changed since the code last published one. A purpose whose
 * code never published (an operator chose first) keeps what was chosen.
 */
async function changedInCode(em: EntityManager, purpose: string, start: ProfileSpec) {
  const last = await em.findOne(
    AiProfile,
    { purpose, publishedBy: STARTING },
    { orderBy: { versionNo: 'desc' } },
  );
  return last !== null && !same(last, start);
}

/** Publishes the code's starting profile as the purpose's next version; the published one goes back. */
async function publishStart(
  em: EntityManager,
  purpose: string,
  start: ProfileSpec,
  published: Row | null,
): Promise<number> {
  // After the highest version, drafts included, so it never takes a draft's number.
  const [top] = await em.execute<{ n: number | null }[]>(
    'select max(version_no) as n from ai_profiles where purpose = ?',
    [purpose],
  );
  const version = Number(top?.n ?? 0) + 1;
  await em
    .getKysely<{ ai_profiles: Record<string, unknown> }>()
    .insertInto('ai_profiles')
    .values({
      id: uuidv7(),
      purpose,
      version_no: version,
      state: 'published',
      runtime: start.runtime,
      candidates: JSON.stringify(start.candidates),
      choose: start.choose ?? 'listed',
      instructions: start.instructions,
      limits: JSON.stringify(start.limits),
      published_by: STARTING,
      published_at: new Date(),
      created_at: new Date(),
    })
    .onConflict((oc) => oc.columns(['purpose', 'version_no']).doNothing())
    .execute();
  if (published) await em.nativeUpdate(AiProfile, { id: published.id }, { state: 'previous' });
  return version;
}

/** A version a replay comparison runs a purpose's calls on (`ai/replay.ts`). */
export interface Pin {
  purpose: string;
  version: number;
  spec: ProfileSpec;
}

const pinned = new AsyncLocalStorage<Pin>();

/** Runs `work` with the purpose's calls on this version, whatever is published: a replay's side. */
export const onVersion = <T>(pin: Pin, work: () => Promise<T>): Promise<T> => pinned.run(pin, work);

/**
 * The profile a call runs on, with its version:
 * - inside `onVersion` (a replay comparison), the version it names;
 * - an eval's `override` (version 0), only with `APE_ALLOW_LIVE_AI=1` and never in production;
 * - otherwise the published profile, or the starting profile saved as version 1 on first use.
 *   Outside production, a starting profile changed in code since the code last published one is
 *   published as the next version, so a choice made in the console stays until the code changes.
 */
export async function profileFor(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  override?: ProfileSpec,
): Promise<{ spec: ProfileSpec; version: number }> {
  const pin = pinned.getStore();
  if (pin?.purpose === purpose.key) return { spec: pin.spec, version: pin.version };
  const production = productionSetup(ctx.app.env.APE_ENV);
  if (override) {
    if (production || !ctx.app.env.APE_ALLOW_LIVE_AI) {
      throw new Error('A profile override is for evals: it needs APE_ALLOW_LIVE_AI=1');
    }
    return { spec: filled(override), version: 0 };
  }
  const em = ctx.app.orm.em.fork();
  const published = await em.findOne(AiProfile, { purpose: purpose.key, state: 'published' });
  const start = config.profiles[purpose.key];
  const keep =
    published &&
    (production ||
      !start ||
      same(published, start) ||
      !(await changedInCode(em, purpose.key, start)));
  if (published && keep) return { spec: specOf(published), version: published.versionNo };
  if (!start) throw new Error(`No starting profile for AI purpose "${purpose.key}"`);
  const version = await publishStart(em, purpose.key, start, published);
  return { spec: filled(start), version };
}

/** The purpose a module declares, or 404 (AI › Profiles reads purposes by key). */
export function purposeOf(ctx: Ctx, key: string): PurposeDef {
  const purpose = ctx.app.modules.flatMap((m) => m.purposes ?? []).find((p) => p.key === key);
  if (!purpose) throw notFound();
  return purpose;
}

/** The purpose's class: a class not configured clears nothing and counts as carrying personal data. */
export function classOf(config: AiConfig, purpose: PurposeDef) {
  const cls = config.classes[purpose.class];
  return {
    key: purpose.class,
    providers: [...(cls?.providers ?? [])],
    personal: !cls || Boolean(cls.personal),
  };
}

/** Writes to one purpose's profiles (draft, comparison, publish, roll back) wait for each other. */
export const lockPurpose = (em: EntityManager, purpose: string) =>
  em.execute('select pg_advisory_xact_lock(hashtext(?))', [`ai_profiles:${purpose}`]);

/** The published row, saved from the code's starting profile on first use, as a call saves it. */
export async function publishedRow(ctx: Ctx, config: AiConfig, purpose: PurposeDef) {
  if (config.profiles[purpose.key]) await profileFor(ctx, config, purpose);
  return ctx.app.orm.em.fork().findOne(AiProfile, { purpose: purpose.key, state: 'published' });
}

export const draftRow = (ctx: Ctx, purpose: string) =>
  ctx.app.orm.em.fork().findOne(AiProfile, { purpose, state: 'draft' });
