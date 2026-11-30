import { type ContentCheckResults, type ContentQaReason, zKey } from '@buffcore/contracts/content';
import type { Ctx, PurposeDef } from '@buffcore/server';
import { z } from 'zod';
import { AiInputRejected, type AiTool, agent, defineTool } from '../ai/index.ts';
import { CONTENT_SQL, runChecks } from '../content/index.ts';
import type { GenerationConfig } from './config.ts';
import type { RunItem, RunJob } from './generate.ts';

/** AI QA: BuffCore's `content.qa` agent, guided by the product's playbook. It checks; it never decides. */

export const QA_PURPOSE = 'content.qa';

/** Tries per item: the first and at most two regenerations; then a failed item is flagged. */
export const MAX_TRIES = 3;

/** What AI QA answers about one item: passed, or the reasons it fails. */
const QaAnswer = z.object({
  passed: z.boolean(),
  reasons: z.array(z.string().trim().min(1).max(500)).max(10),
});
type QaAnswer = z.infer<typeof QaAnswer>;

/**
 * The `content.qa` purpose. BuffCore declares it; the product gives its class and its instructions
 * (the QA playbook, by version), and its starting profile in `aiModule({ profiles })`.
 */
export function qaPurpose(qa: GenerationConfig['qa']): PurposeDef {
  return {
    key: QA_PURPOSE,
    class: qa.class,
    kind: 'agent',
    description:
      "AI QA of one generated content item by the product's playbook: passed, or the reasons it fails.",
    instructions: qa.instructions,
    output: QaAnswer,
    // A failure without a reason can't be regenerated or read by the reviewer.
    check: (output) =>
      !(output as QaAnswer).passed && (output as QaAnswer).reasons.length === 0
        ? 'a failed item needs a reason'
        : undefined,
  };
}

/** BuffCore's QA tool: what is live now for an item of this kind and language, by key. */
export function readLive(ctx: Ctx, kind: string, locale: string): AiTool<{ key: string }> {
  return defineTool({
    description: `Read what is live now for a "${kind}" item in ${locale}, by its key: its content and version number, or live: false when nothing is published.`,
    input: z.object({ key: zKey }),
    run: async ({ key }) => {
      const [live] = await ctx.app.orm.em
        .fork()
        .execute<{ version_no: number; content: unknown }[]>(
          `select v.version_no, v.content from ${CONTENT_SQL.items} i
           join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
           where i.kind = ? and i.key = ? and i.locale = ?`,
          [kind, key, locale],
        );
      return live
        ? { key, live: true, versionNo: live.version_no, content: live.content }
        : { key, live: false };
    },
  });
}

/**
 * One try of an item: the kind's code checks (and, in a translation run, BuffCore's translation
 * checks), then, when they all pass, AI QA (with `read_live` and the kind's QA tools). Answers
 * every code check's result, to store on the version, and why the try failed (empty when it
 * passed). A failing check skips AI QA: the item regenerates anyway, so QA would only cost money.
 */
export async function tryItem(
  ctx: Ctx,
  job: RunJob,
  item: RunItem,
  attempt: number,
): Promise<{ checks: ContentCheckResults; failed: ContentQaReason[] }> {
  const { kind, set } = job;
  const checks = {
    ...job.translation?.checks(ctx, item),
    ...runChecks(ctx.app, { kind, key: item.key, locale: set.locale }, item.content),
  };
  const failing = Object.entries(checks).flatMap(([check, text]) =>
    text === null ? [] : [{ attempt, check, text }],
  );
  if (failing.length > 0) return { checks, failed: failing };
  await job.live();
  const answer = await askQa(ctx, job, item);
  if (typeof answer === 'string')
    return { checks, failed: [{ attempt, check: null, text: answer }] };
  const failed = answer.passed
    ? []
    : answer.reasons.map((text) => ({ attempt, check: null, text }));
  return { checks, failed };
}

/**
 * AI QA's answer on one item; or, when the item holds what BuffCore's input check refuses to give a
 * model (text that reads as contact details), why it couldn't be checked, for a person to read.
 */
async function askQa(ctx: Ctx, job: RunJob, item: RunItem): Promise<QaAnswer | string> {
  const { kind, set } = job;
  try {
    const { output } = await agent<QaAnswer>(ctx, {
      purpose: QA_PURPOSE,
      input: {
        kind,
        key: item.key,
        locale: set.locale,
        content: item.content,
        request: job.input,
        ...(job.redo ? { note: job.redo.note } : {}),
      },
      // Its reasons are for the person who reads the report: in the language the run started in.
      locale: ctx.locale,
      tools: { ...job.config.qaTools, read_live: readLive(ctx, kind, set.locale) },
      refs: { run: job.runId, item: item.itemId },
      signal: job.signal,
    });
    return output;
  } catch (error) {
    if (error instanceof AiInputRejected) return `AI QA could not be given it: ${error.message}`;
    throw error;
  }
}
