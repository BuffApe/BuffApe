import {
  type OutsideActAnswer,
  type OutsideMergeReply,
  outsideActAnswerSchema,
  outsideMergeBodySchema,
  type Viewer,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { defaultMergeTools } from '../change-merge.ts';
import { serialized } from '../change-merge-serial.ts';
import { hostCall } from './host-call.ts';
import type { HostOutside } from './outside.ts';
import type { UiRoute } from './routes.ts';
import { studioT } from './studio-messages.ts';

const DEFAULT_TIMEOUT = 5_000;
/** After a timeout or a closed studio, the lock waits this many time limits for `act` to settle. */
export const HOLD_FACTOR = 4;
const status = { merged: 200, pending: 202 } as const;

/**
 * One call to the host's `act`, in the studio's one merge queue: it waits for no one and refuses
 * while another merge holds the lock (as a studio merge does). The Autopilot merge hold stops only
 * Autopilot, so it does not refuse a person's outside Merge, as it does not refuse an inside one.
 */
export async function outsideMerge(
  root: string,
  outside: HostOutside,
  viewer: Readonly<Viewer>,
  change: string,
  stop?: AbortSignal,
): Promise<OutsideMergeReply> {
  const act = outside.changes?.act;
  if (!act) return { status: 'error' };
  // The same frozen viewer the reads get: the host's code cannot widen its own rights.
  const verified = {
    ...viewer,
    rights: viewer.rights === 'all' ? ('all' as const) : [...viewer.rights],
  };
  if (verified.rights !== 'all') Object.freeze(verified.rights);
  Object.freeze(verified);
  const timeout = outside.timeoutMs ?? DEFAULT_TIMEOUT;
  const answered = Promise.withResolvers<OutsideMergeReply>();
  const queued = serialized(root, `outside ${change}`, defaultMergeTools, async () => {
    let running: Promise<unknown> = Promise.resolve();
    const reply = await hostCall<OutsideMergeReply>(
      (signal) => {
        running = Promise.resolve().then(() =>
          act(Object.freeze({ viewer: verified, change, signal })),
        );
        return running;
      },
      (answer) => {
        const parsed = outsideActAnswerSchema.safeParse(answer);
        return parsed.success ? parsed.data : { status: 'error' };
      },
      (reason) => ({ status: reason }),
      timeout,
      stop,
    );
    // A settled `act` frees the queue before the answer is sent. One still running (a timeout, a
    // closed studio) has its signal aborted, but the host may still be merging: the answer goes out
    // now and the queue stays taken until it settles, for at most HOLD_FACTOR time limits.
    if (await settledWithin(running, 0)) return reply;
    answered.resolve(reply);
    if (!(await settledWithin(running, timeout * HOLD_FACTOR)))
      console.error(studioT('ui.outside.lockReleased', { change, ms: timeout * HOLD_FACTOR }));
    return reply;
  }).then(
    (result): OutsideMergeReply => ('ok' in result ? { status: 'busy' } : result),
    (): OutsideMergeReply => ({ status: 'error' }),
  );
  return Promise.race([answered.promise, queued]);
}

async function settledWithin(running: Promise<unknown>, bound: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((done) => {
    timer = setTimeout(() => done(false), bound);
  });
  try {
    return await Promise.race([
      running.then(
        () => true,
        () => true,
      ),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Person-only, like `/api/merge`: no MCP tool and no Autopilot path calls it. */
export function outsideMergeRoute(root: string): UiRoute {
  return {
    method: 'POST',
    path: workbenchApi.outsideMerge,
    right: 'build',
    origin: true,
    handle: async ({ hosted, outside, identity, body, stop, signal }) => {
      if (!hosted || !outside?.changes?.act || !identity)
        return { status: 404, body: { error: studioT('ui.outside.unavailable') } };
      const parsed = outsideMergeBodySchema.safeParse(await body());
      if (!parsed.success) return { status: 400, body: { error: studioT('ui.outside.invalid') } };
      // Only the studio closing stops the host's merge: a closed connection does not.
      const reply = await outsideMerge(
        root,
        outside,
        identity.viewer,
        parsed.data.change,
        stop ?? signal,
      );
      return { status: answered(reply) ? status[reply.status] : 409, body: reply };
    },
  };
}

const answered = (
  reply: OutsideMergeReply,
): reply is Extract<OutsideActAnswer, { status: 'merged' | 'pending' }> =>
  reply.status === 'merged' || reply.status === 'pending';
