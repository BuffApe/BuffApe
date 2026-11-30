// A replay comparison as AI › Profiles reads it: its cases (the logged calls or test cases it
// runs), each side's answer to each, and both sides in numbers. Answers are `ai_calls` rows with
// `refs.replay`; a logged call the published version answered is its own answer (from the log).
import type { ReplayComparison, ReplaySide, ReplaySummary } from '@buffcore/contracts/ai';
import type { InferEntity } from '@buffcore/db';
import { type Ctx, notFound } from '@buffcore/server';
import { aiConfig } from './config.ts';
import { AiCall, AiProfile, type ReplayRecord } from './entities.ts';
import { draftRow, type ProfileRow, purposeOf } from './profiles.ts';

type Call = InferEntity<typeof AiCall>;

/** A recorded tool result a replay answers with: the logged call's, or the test case's. */
export interface Recorded {
  tool: string;
  input: unknown;
  output: unknown;
}

/** What one case runs: its input and language, the tool results on record, and its logged call. */
export interface ReplayCaseInput {
  id: string;
  locale: string;
  input: unknown;
  tools: Recorded[];
  logged: Call | null;
}

/** The tool calls a logged call made that returned a result. */
const recordedOf = (call: Call): Recorded[] =>
  (call.steps ?? [])
    .flatMap((s) => s.toolCalls)
    .filter((c) => c.output !== undefined && !c.error)
    .map(({ tool, input, output }) => ({ tool, input, output }));

/** The comparison's cases, in order. A case no longer there (a test case removed) is left out. */
export async function replayCases(
  ctx: Ctx,
  purpose: string,
  record: ReplayRecord,
): Promise<ReplayCaseInput[]> {
  const { source } = record;
  if (source.kind === 'testSet') {
    const set = aiConfig(ctx.app).testSets?.[purpose]?.[source.locale] ?? [];
    return record.cases.flatMap((n) => {
      const c = set[Number(n) - 1];
      if (!c) return [];
      return [
        { id: n, locale: source.locale, input: c.input, tools: [...(c.tools ?? [])], logged: null },
      ];
    });
  }
  const rows = await ctx.app.orm.em.fork().find(AiCall, { id: { $in: record.cases } });
  return record.cases.flatMap((id) => {
    const call = rows.find((r) => r.id === id);
    if (!call) return [];
    return [{ id, locale: call.locale, input: call.input, tools: recordedOf(call), logged: call }];
  });
}

/** The published side answers from the log when the logged call ran on it and got an answer. */
export const answeredInLog = (c: ReplayCaseInput, record: ReplayRecord) =>
  c.logged?.profileVersion === record.published &&
  (c.logged.status === 'ok' || c.logged.status === 'check_failed');

type Answer = NonNullable<ReplayComparison['cases'][number]['draft']>;

/** One side's answer: its last attempt, with every attempt's cost and time. */
function answerOf(calls: readonly Call[], fromLog: boolean): Answer | null {
  const last = calls.at(-1);
  if (!last) return null;
  return {
    callId: last.id,
    status: last.status,
    output: last.output ?? null,
    error: last.error ?? null,
    provider: last.provider,
    model: last.model,
    checks: last.checks ?? [],
    costMicroUsd: calls.reduce((sum, c) => sum + Number(c.costMicroUsd), 0),
    latencyMs: calls.reduce((sum, c) => sum + c.latencyMs, 0),
    fromLog,
  };
}

const median = (values: number[]): number | null => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  if (sorted.length === 0) return null;
  return Number.isInteger(mid)
    ? Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2)
    : (sorted[Math.floor(mid)] ?? null);
};

/** One side in numbers: answered cases by result, cost, the p50 of those that answered. */
function sideOf(version: ProfileRow, answers: readonly (Answer | null)[]): ReplaySide {
  const got = answers.filter((a): a is Answer => a !== null);
  const answered = got.filter((a) => a.status === 'ok' || a.status === 'check_failed');
  const passed = got.filter((a) => a.status === 'ok' && a.checks.every((c) => c.passed)).length;
  return {
    version: version.versionNo,
    candidates: version.candidates,
    choose: version.choose,
    passed,
    failedChecks: answered.length - passed,
    errors: got.length - answered.length,
    costMicroUsd: got.reduce((sum, a) => sum + a.costMicroUsd, 0),
    p50Ms: median(answered.map((a) => a.latencyMs)),
    fromLog: got.filter((a) => a.fromLog).length,
  };
}

/** The comparison's cases with both answers, and its summary. */
async function compare(ctx: Ctx, draft: ProfileRow, record: ReplayRecord) {
  const em = ctx.app.orm.em.fork();
  const published = await em.findOneOrFail(AiProfile, {
    purpose: draft.purpose,
    versionNo: record.published,
  });
  const cases = await replayCases(ctx, draft.purpose, record);
  const calls = await em
    .createQueryBuilder(AiCall, 'c')
    .where(`c.refs->>'replay' = ?`, [record.id])
    .andWhere({ purpose: draft.purpose })
    .orderBy({ id: 'asc' })
    .getResultList();
  const side = (c: ReplayCaseInput, version: number) =>
    calls.filter((call) => call.refs?.case === c.id && call.profileVersion === version);
  const rows = cases.map((c) => {
    const logged = c.logged && answeredInLog(c, record) ? c.logged : null;
    return {
      id: c.id,
      locale: c.locale,
      input: c.input,
      published: logged ? answerOf([logged], true) : answerOf(side(c, record.published), false),
      draft: answerOf(side(c, draft.versionNo), false),
    };
  });
  const summary: ReplaySummary = {
    at: record.at,
    by: record.by,
    source: { ...record.source, count: record.cases.length },
    status: record.status,
    done: rows.filter((r) => r.published && r.draft).length,
    published: sideOf(
      published,
      rows.map((r) => r.published),
    ),
    draft: sideOf(
      draft,
      rows.map((r) => r.draft),
    ),
  };
  return { summary, cases: rows };
}

export async function replaySummary(
  ctx: Ctx,
  draft: ProfileRow,
  record: ReplayRecord,
): Promise<ReplaySummary> {
  return (await compare(ctx, draft, record)).summary;
}

/** A comparison case by case: each input with both answers, as far as it has run. */
export async function comparisonOf(
  ctx: Ctx,
  draft: ProfileRow,
  record: ReplayRecord,
): Promise<ReplayComparison> {
  const { summary, cases } = await compare(ctx, draft, record);
  return { ...summary, purpose: draft.purpose, id: record.id, cases };
}

/** The draft's comparison; 404 when it has none. */
export async function replayComparison(ctx: Ctx, key: string): Promise<ReplayComparison> {
  purposeOf(ctx, key);
  const draft = await draftRow(ctx, key);
  if (!draft?.replay) throw notFound();
  return comparisonOf(ctx, draft, draft.replay);
}
