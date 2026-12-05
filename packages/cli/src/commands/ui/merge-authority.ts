import { type Viewer, viewerSchema } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { z } from 'zod';
import type { Check } from '../change.ts';
import type { UiIdentity } from './host.ts';
import { hostCall } from './host-call.ts';
import { en } from './merge-authority.en.ts';
import { es } from './merge-authority.es.ts';

export type MergeFacts = Readonly<{
  change: string;
  head: string;
  base: string;
  candidate: string;
  checks: readonly Readonly<{ head: string; results: readonly Readonly<Check>[] }>[];
}>;
export type HostMergeInput = MergeFacts &
  Readonly<{
    viewer: Readonly<Viewer>;
    agent?: string;
    signal: AbortSignal;
    /** Run the final write here, including when publishing a queued request. */
    publish: HostPublish;
    /** Autopilot's ask only: names it to `settleHostMerge` when a queue merges it later. */
    claim?: string;
  }>;
export type HostMergeAnswer =
  | { status: 'merged'; head: string; receipt: string }
  | { status: 'not_merged'; code: string }
  | { status: 'pending' };
export type HostPublish = (
  write: () => HostMergeAnswer | Promise<HostMergeAnswer>,
) => Promise<HostMergeAnswer>;
/** Idempotent for one change/head: return its current decision; never start a second merge.
 * Must be cancellation-safe. Do not recursively enter mergeOne: BuffCore holds its lock.
 */
export type HostMerge = (input: HostMergeInput) => Promise<HostMergeAnswer>;
export interface MergeConfiguration {
  readonly merge?: HostMerge;
  readonly mergeTimeoutMs?: number;
}
export type MergeContext = Readonly<{
  merge: HostMerge;
  timeout: number;
  viewer: Readonly<Viewer>;
  agent?: string;
}>;
const messages = createI18n({ catalogs: [{ en, es }] });
export const mergeT = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );
const reserved: Record<string, keyof typeof en> = {
  merge_authority_error: 'ui.merge.error',
  merge_authority_timeout: 'ui.merge.timeout',
  merge_authority_invalid: 'ui.merge.invalid',
  merge_artifact_changed: 'ui.merge.changed',
  merge_not_observed: 'ui.merge.unobserved',
  merge_record_failed: 'ui.merge.record',
  merge_publication_lock: 'ui.merge.publicationLock',
  merge_settle_invalid: 'ui.merge.settleRefused',
  merge_settle_unknown: 'ui.merge.settleRefused',
};
export const reservedCode = (code: string) =>
  Object.hasOwn(reserved, code) || code === mergeHeldCode;
export const mergeHeldCode = 'autopilot_merge_held';
export const mergeMessage = (code: string) =>
  mergeT(Object.hasOwn(reserved, code) ? (reserved[code] as keyof typeof en) : 'ui.merge.refused', {
    code,
  });
export const mergeRefusal = (code: string) => ({
  ok: false as const,
  reason: 'held' as const,
  code,
  detail: mergeMessage(code),
});
export const mergeWaiting = () => ({
  ok: false as const,
  reason: 'held' as const,
  status: 'pending' as const,
  detail: mergeT('ui.merge.pending'),
});
export function mergeTimeout(bound = 5_000): number {
  if (!Number.isInteger(bound) || bound < 1 || bound > 30_000)
    throw new Error(mergeT('ui.merge.config'));
  return bound;
}
export function mergeContext(
  source: MergeConfiguration & { identity?: Pick<UiIdentity, 'viewer'>; hosted?: boolean },
  agent?: string,
): MergeContext | undefined {
  if (!source.merge) return;
  const parsed = viewerSchema.safeParse(source.identity?.viewer);
  if (
    !source.hosted ||
    !parsed.success ||
    (parsed.data.rights !== 'all' && !parsed.data.rights.includes('build'))
  )
    throw new Error(mergeT('ui.merge.identity'));
  const viewer = parsed.data;
  if (Array.isArray(viewer.rights)) Object.freeze(viewer.rights);
  return Object.freeze({
    merge: source.merge,
    timeout: mergeTimeout(source.mergeTimeoutMs),
    viewer: Object.freeze(viewer),
    ...(agent ? { agent } : {}),
  });
}
/** A server owns its sends; engine options cannot silently replace its configuration. */
export function turnMergeConfiguration(
  options: MergeConfiguration,
  source?: MergeConfiguration & { mergeServer?: boolean },
): MergeConfiguration {
  if (!source?.mergeServer) {
    // A route outside a server passes `merge: undefined`; that must not erase the engine's hook.
    const { merge, mergeTimeoutMs } = source ?? {};
    if (
      (merge && options.merge && merge !== options.merge) ||
      (mergeTimeoutMs !== undefined &&
        options.mergeTimeoutMs !== undefined &&
        mergeTimeoutMs !== options.mergeTimeoutMs)
    )
      throw new Error(mergeT('ui.merge.config'));
    const hook = merge ?? options.merge;
    const bound = mergeTimeoutMs ?? options.mergeTimeoutMs;
    return {
      ...(hook ? { merge: hook } : {}),
      ...(bound !== undefined ? { mergeTimeoutMs: bound } : {}),
    };
  }
  if (
    (options.merge && options.merge !== source.merge) ||
    ((options.merge || source.merge) &&
      options.mergeTimeoutMs !== undefined &&
      mergeTimeout(options.mergeTimeoutMs) !== mergeTimeout(source.mergeTimeoutMs))
  )
    throw new Error(mergeT('ui.merge.config'));
  return { merge: source.merge, mergeTimeoutMs: source.mergeTimeoutMs };
}
export const fullSha = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
export const refusalCode = z
  .string()
  .max(64)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/);
export const receiptText = z
  .string()
  .min(1)
  .max(2048)
  .refine(
    (s) =>
      s.trim().length > 0 &&
      [...s].every((c) => {
        const code = c.codePointAt(0) ?? 0;
        return code >= 32 && (code < 127 || code > 159);
      }),
  );
const answerSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('merged'), head: fullSha, receipt: receiptText }),
  z.strictObject({ status: z.literal('not_merged'), code: refusalCode }),
  z.strictObject({ status: z.literal('pending') }),
]);
const refused = (code: string): HostMergeAnswer => ({ status: 'not_merged', code });
function validated(value: unknown, head: string): HostMergeAnswer {
  const parsed = answerSchema.safeParse(value);
  if (!parsed.success || (parsed.data.status === 'merged' && parsed.data.head !== head))
    return refused('merge_authority_invalid');
  if (parsed.data.status === 'not_merged' && reservedCode(parsed.data.code))
    return refused('merge_authority_invalid');
  return parsed.data;
}
export function immutableFacts(facts: MergeFacts): MergeFacts {
  return Object.freeze({
    change: facts.change,
    head: facts.head,
    base: facts.base,
    candidate: facts.candidate,
    checks: Object.freeze(
      facts.checks.map((check) =>
        Object.freeze({
          head: check.head,
          results: Object.freeze(
            check.results.map((result) =>
              Object.freeze({
                command: result.command,
                ok: result.ok,
                exitCode: result.exitCode,
                ...(result.afterMerge ? { afterMerge: true as const } : {}),
              }),
            ),
          ),
        }),
      ),
    ),
  });
}
/** One bounded call, with late settlements consumed and no fallback or retry. */
export async function callMerge(
  context: MergeContext,
  facts: MergeFacts,
  publication: 'person' | HostPublish,
  signal?: AbortSignal,
  current: () => boolean = () => true,
  claim?: string,
): Promise<HostMergeAnswer> {
  try {
    if (signal?.aborted) return refused('merge_authority_error');
    const input = {
      ...immutableFacts(facts),
      viewer: context.viewer,
      ...(context.agent ? { agent: context.agent } : {}),
      ...(claim ? { claim } : {}),
    };
    if (!current()) return refused('merge_artifact_changed');
    let published = false;
    const publish: HostPublish = async (write) => {
      const answer = publication === 'person' ? await write() : await publication(write);
      published ||= answer.status === 'merged';
      return answer;
    };
    return await hostCall(
      (signal) => context.merge(Object.freeze({ ...input, signal, publish })),
      (value) => {
        const answer = validated(value, facts.head);
        return publication !== 'person' && answer.status === 'merged' && !published
          ? refused('merge_authority_invalid')
          : answer;
      },
      (reason) => refused(`merge_authority_${reason}`),
      context.timeout,
      signal,
    );
  } catch {
    return refused('merge_authority_error');
  }
}
