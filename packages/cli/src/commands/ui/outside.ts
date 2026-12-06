import {
  type OutsideActAnswer,
  type OutsideReply,
  type OutsideState,
  outsideChangesReadSchema,
  outsideIssuesReadSchema,
  outsideSourceSchema,
  type Viewer,
} from '@buffcore/contracts/workbench';
import type { ZodType } from 'zod';
import { hostCall } from './host-call.ts';
import { studioT } from './studio-messages.ts';

const DEFAULT_TIMEOUT = 5_000;

export type HostOutsideReadInput = Readonly<{ viewer: Readonly<Viewer>; signal: AbortSignal }>;
type HostSource = Readonly<{
  source: string;
  read: (input: HostOutsideReadInput) => Promise<unknown>;
}>;

export type AnswerResult =
  | { status: 'recorded'; receipt: string }
  | { status: 'refused'; code: string }
  | { status: 'pending' };

export type HostOutside = Readonly<{
  issues?: HostSource & {
    /** Reserved for the person's decision tap. */
    answer?: (
      input: HostOutsideReadInput & Readonly<{ topic: string; option: string }>,
    ) => Promise<AnswerResult>;
  };
  changes?: HostSource & {
    /**
     * A person pressed Merge on this change: merge it (the host checks the id is one it listed and
     * that this viewer may merge it), or answer `refused` with a code, or `pending`.
     */
    act?: (input: HostOutsideReadInput & Readonly<{ change: string }>) => Promise<OutsideActAnswer>;
  };
  timeoutMs?: number;
}>;

export interface OutsideConfiguration {
  /** Sources owned by the signed-in host. */
  readonly outside?: HostOutside;
}

export function checkedOutside(outside: HostOutside | undefined, signedIn: boolean) {
  if (!outside) return;
  if (!signedIn) throw new Error(studioT('ui.outside.signIn'));

  const { issues, changes, timeoutMs = DEFAULT_TIMEOUT } = outside;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
    throw new Error(studioT('ui.outside.timeout'));
  for (const registration of [issues, changes]) {
    if (!registration) continue;
    if (
      !outsideSourceSchema.safeParse(registration.source).success ||
      typeof registration.read !== 'function'
    )
      throw new Error(studioT('ui.outside.source'));
  }
  if (changes?.act !== undefined && typeof changes.act !== 'function')
    throw new Error(studioT('ui.outside.source'));
  if (!issues && !changes) return;
  return {
    issues: issues && { source: issues.source, read: issues.read, answer: issues.answer },
    changes: changes && { source: changes.source, read: changes.read, act: changes.act },
    timeoutMs,
  };
}

export function outsideState(outside?: HostOutside): OutsideState | undefined {
  if (!outside?.issues && !outside?.changes) return;
  return {
    ...(outside.issues ? { issues: { source: outside.issues.source } } : {}),
    ...(outside.changes ? { changes: { source: outside.changes.source } } : {}),
    ...(typeof outside.issues?.answer === 'function' ? { answers: true } : {}),
    ...(typeof outside.changes?.act === 'function' ? { merges: true } : {}),
  };
}

async function readSource<T extends object>(
  registration: HostSource,
  schema: ZodType<T>,
  viewer: Readonly<Viewer>,
  timeoutMs: number,
  stop?: AbortSignal,
) {
  const { source, read } = registration;
  const deadline = performance.now() + timeoutMs;
  const unknown = { source, state: 'unknown' } as const;
  return hostCall<(T & { source: string; state: 'ok' }) | { source: string; state: 'unknown' }>(
    (signal) => read({ viewer, signal }),
    (answer) =>
      performance.now() >= deadline ? unknown : { ...schema.parse(answer), source, state: 'ok' },
    () => unknown,
    timeoutMs,
    stop,
  );
}

export async function outsideRead(
  outside: HostOutside,
  viewer: Viewer,
  stop?: AbortSignal,
): Promise<OutsideReply> {
  const { issues, changes, timeoutMs = DEFAULT_TIMEOUT } = outside;
  // Both hooks see the same validated viewer. Neither can change the other's rights.
  const verified = {
    ...viewer,
    rights: viewer.rights === 'all' ? ('all' as const) : [...viewer.rights],
  };
  if (verified.rights !== 'all') Object.freeze(verified.rights);
  Object.freeze(verified);
  const [issueReply, changeReply] = await Promise.all([
    issues && readSource(issues, outsideIssuesReadSchema, verified, timeoutMs, stop),
    changes && readSource(changes, outsideChangesReadSchema, verified, timeoutMs, stop),
  ]);
  return {
    ...(issueReply ? { issues: issueReply } : {}),
    ...(changeReply ? { changes: changeReply } : {}),
  };
}
