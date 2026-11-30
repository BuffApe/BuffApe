// A replay comparison: the draft and the published version answer the same inputs on the worker,
// through the same `run` and `agent` paths as any call, each pinned to its version. The inputs are
// the purpose's last logged ones (never for a class carrying personal data) or the product's test
// set. A replay never acts: the model's tools answer from the record (the logged call's results,
// or the test case's), otherwise "not available in a replay". Its calls are logged and cost what
// calls cost.
import type { ReplayComparison } from '@buffcore/contracts/ai';
import { uuidv7 } from '@buffcore/db';
import { type Ctx, enqueue, notFound, type PurposeDef } from '@buffcore/server';
import { z } from 'zod';
import { agent } from './agent.ts';
import { AiInputRejected, AiUnavailable } from './call.ts';
import {
  answeredInLog,
  comparisonOf,
  type Recorded,
  type ReplayCaseInput,
  replayCases,
} from './comparison.ts';
import { type AiConfig, aiConfig, profileProblems } from './config.ts';
import { AiProfile, type ReplayRecord } from './entities.ts';
import { profileRefused, replayNoCases } from './errors.ts';
import {
  canonical,
  classOf,
  lockPurpose,
  onVersion,
  type ProfileRow,
  publishedRow,
  purposeOf,
  specOf,
} from './profiles.ts';
import { runAi } from './run.ts';
import { type AiTool, defineTool } from './tools.ts';

export const REPLAY_JOB = 'ai.replay';

/** A comparison on logged calls takes the purpose's latest inputs, each once. */
const LOGGED = 20;

/** What a tool says in a replay to a call the record doesn't have. */
export const NOT_AVAILABLE = 'not available in a replay';

/** The latest distinct inputs the purpose's calls kept (not a replay's own calls), newest first. */
async function loggedInputs(ctx: Ctx, purpose: string): Promise<string[]> {
  const rows = await ctx.app.orm.em.fork().execute<{ id: string }[]>(
    `select id from (
       select distinct on (input::text) id, at from ai_calls
       where purpose = ? and input is not null and refs->>'replay' is null
       order by input::text, at desc
     ) latest order by at desc limit ${LOGGED}`,
    [purpose],
  );
  return rows.map((r) => r.id);
}

/**
 * The cases a comparison runs: logged inputs where the class carries no personal data and some are
 * kept, else the test set in the reader's language (or its first language).
 */
async function sourceFor(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
): Promise<Pick<ReplayRecord, 'source' | 'cases'>> {
  if (!classOf(config, purpose).personal) {
    const logged = await loggedInputs(ctx, purpose.key);
    if (logged.length > 0) return { source: { kind: 'logged' }, cases: logged };
  }
  const sets = config.testSets?.[purpose.key] ?? {};
  const has = (locale: string | undefined) => locale && (sets[locale]?.length ?? 0) > 0;
  const locale = [ctx.locale, ctx.locale.split('-')[0], ...Object.keys(sets)].find(has);
  if (!locale) throw replayNoCases;
  const cases = (sets[locale] ?? []).map((_, i) => String(i + 1));
  return { source: { kind: 'testSet', locale }, cases };
}

/** Start comparing the draft with the published version; a comparison running is replaced. */
export async function startReplay(ctx: Ctx, key: string): Promise<ReplayComparison> {
  const config = aiConfig(ctx.app);
  const purpose = purposeOf(ctx, key);
  const published = await publishedRow(ctx, config, purpose);
  const { draft, record } = await ctx.app.orm.em.fork().transactional(async (em) => {
    await lockPurpose(em, key);
    const draft = await em.findOne(AiProfile, { purpose: key, state: 'draft' });
    if (!draft || !published) throw notFound();
    const problems = profileProblems(ctx.app, config, purpose, specOf(draft));
    if (problems.length > 0) throw profileRefused(problems);
    const record: ReplayRecord = {
      id: uuidv7(),
      at: new Date().toISOString(),
      by: ctx.actor?.id ?? 'system',
      published: published.versionNo,
      ...(await sourceFor(ctx, config, purpose)),
      status: 'running',
    };
    em.assign(draft, { replay: record });
    await em.flush();
    return { draft, record };
  });
  await enqueue(ctx, REPLAY_JOB, { purpose: key, replayId: record.id }, { key: record.id });
  return comparisonOf(ctx, draft, record);
}

/** The case's tools for the model: each answers from the record, and nothing runs. */
export function recordedTools(recorded: readonly Recorded[]): Record<string, AiTool> {
  const names = [...new Set(recorded.map((r) => r.tool))];
  return Object.fromEntries(
    names.map((name) => [
      name,
      defineTool({
        description: `The product's ${name} tool.`,
        input: z.looseObject({}),
        run: (input) => {
          const hit = recorded.find(
            (r) => r.tool === name && canonical(r.input) === canonical(input),
          );
          if (!hit) throw new Error(NOT_AVAILABLE);
          return hit.output;
        },
      }),
    ]),
  );
}

/** One side's answer to one case, logged under the comparison. What happened is on its row. */
async function answer(
  ctx: Ctx,
  purpose: PurposeDef,
  side: ProfileRow,
  c: ReplayCaseInput,
  id: string,
) {
  const options = {
    purpose: purpose.key,
    input: c.input,
    locale: c.locale,
    refs: { replay: id, case: c.id },
    ...(c.tools.length > 0 ? { tools: recordedTools(c.tools) } : {}),
  };
  const pin = { purpose: purpose.key, version: side.versionNo, spec: specOf(side) };
  await onVersion(pin, async () => {
    try {
      if (purpose.kind === 'agent') await agent(ctx, options);
      else await runAi(ctx, aiConfig(ctx.app), options);
    } catch (e) {
      // No answer is an answer here; an input refused leaves the case without one.
      if (!(e instanceof AiUnavailable || e instanceof AiInputRejected)) throw e;
    }
  });
}

/** The draft still has this comparison: not changed, discarded, published or compared again. */
async function current(ctx: Ctx, purpose: string, id: string) {
  const rows = await ctx.app.orm.em
    .fork()
    .execute(
      `select 1 from ai_profiles where purpose = ? and state = 'draft' and replay->>'id' = ?`,
      [purpose, id],
    );
  return rows.length > 0;
}

/**
 * The comparison job: each case in turn, the published side first (unless the log has its answer),
 * then the draft. It stops when the draft no longer has this comparison, and ends `done` whatever
 * happened, so a failure never leaves it running (the failure goes to Operations › Errors).
 */
export async function runReplay(payload: unknown, ctx: Ctx): Promise<void> {
  const { purpose: key, replayId } = payload as { purpose: string; replayId: string };
  const purpose = purposeOf(ctx, key);
  const em = ctx.app.orm.em.fork();
  const draft = await em.findOne(AiProfile, { purpose: key, state: 'draft' });
  const record = draft?.replay;
  if (!draft || record?.id !== replayId) return;
  try {
    const published = await em.findOneOrFail(AiProfile, {
      purpose: key,
      versionNo: record.published,
    });
    for (const c of await replayCases(ctx, key, record)) {
      if (!(await current(ctx, key, replayId))) return;
      if (!answeredInLog(c, record)) await answer(ctx, purpose, published, c, replayId);
      await answer(ctx, purpose, draft, c, replayId);
    }
  } finally {
    await em.execute(
      `update ai_profiles set replay = jsonb_set(replay, '{status}', '"done"') where purpose = ? and replay->>'id' = ?`,
      [key, replayId],
    );
  }
}
