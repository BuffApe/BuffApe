import { z } from 'zod';
import type { ReviewProof } from '../prototype/review-snapshot.ts';
import { commandT as t } from './commands.ts';
import { runnerId, SnapshotSessions, sameSource } from './prototype-snapshot-session.ts';
import type { UiRoute } from './routes.ts';
import type { UiServerOptions } from './server.ts';

export { SNAPSHOT_OUTPUT_BYTES, SNAPSHOT_TIMEOUT_MS } from './prototype-snapshot-session.ts';

const sourceSchema = z.object({ change: z.string(), checkout: z.string(), commit: z.string() });
const requestSchema = z.object({
  action: z.enum(['read', 'start', 'stop']),
  change: z.string().regex(/^(?:C-\d{3,})?$/),
  source: sourceSchema.optional(),
  scenes: z.array(z.string().min(1).max(100)).min(1).max(100).optional(),
});
/** A person-operated snapshot route; execution belongs to the captured session. */
export function prototypeSnapshotRoute(
  options: Pick<UiServerOptions, 'runner' | 'stack' | 'snapshotLimits' | 'onFullSnapshot'>,
  shutdown?: AbortSignal,
): UiRoute & { record: (change: string) => ReviewProof } {
  const sessions = new SnapshotSessions(options, shutdown);
  return {
    method: 'POST',
    path: '/api/prototype/snapshot',
    right: 'build',
    own: true,
    origin: true,
    record: (change) => sessions.record(change),
    handle: ({ body }) => handleSnapshot(options, sessions, body),
  };
}

async function handleSnapshot(
  options: Pick<UiServerOptions, 'stack'>,
  sessions: SnapshotSessions,
  body: () => Promise<unknown>,
) {
  const request = requestSchema.parse(await body());
  if (!request.change) {
    if (request.action !== 'read')
      return { status: 400, body: { error: t('ui.snapshot.noChange') } };
    return { status: 200, body: { status: 'empty', change: request.change } };
  }
  // A click reads what the servers say now, never the app's kept answer; before the sync checks.
  if (request.action === 'start') await options.stack.refresh?.();
  let current: ReturnType<SnapshotSessions['answer']>;
  try {
    current =
      request.action === 'read'
        ? await sessions.read(request.change)
        : sessions.answer(request.change);
  } catch {
    return {
      status: 200,
      body: {
        status: 'unavailable',
        change: request.change,
        reason: t('ui.snapshot.readFailed'),
      },
    };
  }
  if (request.action === 'read') return current;
  if (request.action === 'stop') {
    sessions.stop(request.change);
    return sessions.answer(request.change);
  }
  const linked = current.body.linked;
  if (sessions.busy(request.change, linked))
    return {
      status: 409,
      body: { error: t('ui.run.running', { id: runnerId(request.change, linked) }) },
    };
  if (sessions.closed()) return current;
  const source = current.head;
  if (!sameSource(request.source, current.body.source)) return sessions.answer(request.change);
  // A change in its own checkout starts its own servers; only main's snapshot needs main's.
  const servers = linked ? undefined : options.stack.info().answers;
  if (!linked && (!servers?.app || !servers.admin || !servers.api)) {
    sessions.serversNeeded(request.change);
    return sessions.answer(request.change);
  }
  sessions.start(source, linked, request.scenes);
  return sessions.answer(request.change);
}
