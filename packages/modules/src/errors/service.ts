import { createHash } from 'node:crypto';
import type { InferEntity } from '@buffcore/db';
import { type App, type ErrorReport, has, redact, redactText } from '@buffcore/server';
import { ownerEmails } from '../identity/index.ts';
import { sendTemplate } from '../shared/mail.ts';
import { ErrorEvent, ErrorGroup } from './entities.ts';

/** Error occurrences are kept 30 days (and at most 100 per group). */
export const KEEP_DAYS = 30;
const KEEP_PER_GROUP = 100;

interface Captured {
  type: string;
  message: string;
  stack: string | undefined;
}

function normalize(error: unknown, report: ErrorReport): Captured {
  if (report.client) return { ...report.client, stack: report.client.stack };
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return {
      type: typeof code === 'string' ? code : error.name,
      message: error.message,
      stack: error.stack,
    };
  }
  return { type: 'NonError', message: String(error), stack: undefined };
}

/** The top app frames as `function@file`, without line numbers, skipping libraries and Node internals. */
export function topFrames(stack: string | undefined, max = 5): string[] {
  if (!stack) return [];
  return stack
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) => line.startsWith('at ') && !line.includes('node_modules') && !line.includes('node:'),
    )
    .map((line) => {
      const match = /^at (?:(?<fn>[^(]+) \()?(?<file>[^)]+?)(?::\d+)*\)?$/.exec(line);
      const fn = match?.groups?.fn?.trim() ?? '<anonymous>';
      const file = (match?.groups?.file ?? '').split(/[\\/]/).pop() ?? '';
      return `${fn}@${file}`;
    })
    .slice(0, max);
}

/** Same type and same top frames: the same kind of error. Without frames, the message's shape decides. */
export function fingerprint(c: Captured, where: string | undefined): string {
  const frames = topFrames(c.stack);
  const shape = frames.length
    ? frames
    : [where ?? '', c.message.replace(/\d+/g, '#').slice(0, 200)];
  return createHash('sha1')
    .update([c.type, ...shape].join('|'))
    .digest('hex');
}

/** Capture one error: scrub it, group it, keep a little history, and tell the Owner about new ones. */
export async function captureError(app: App, error: unknown, report: ErrorReport): Promise<void> {
  const raw = normalize(error, report);
  const captured = {
    type: raw.type.slice(0, 100),
    message: redactText(raw.message).slice(0, 1000),
    stack: raw.stack ? redactText(raw.stack).slice(0, 16_000) : undefined,
  };
  const print = fingerprint(raw, report.where);
  const now = new Date();
  const em = app.orm.em.fork();
  let group = await em.findOne(ErrorGroup, { fingerprint: print });
  const isNew = !group;
  const regressed = group?.status === 'resolved';
  if (!group) {
    group = em.create(ErrorGroup, {
      fingerprint: print,
      title: `${captured.type}: ${captured.message.split('\n')[0]}`.slice(0, 200),
      source: report.source,
      where: report.where ?? null,
      firstSeenAt: now,
      lastSeenAt: now,
      firstRelease: report.release ?? null,
    });
  }
  if (regressed) group.status = 'open';
  group.count += 1;
  group.lastSeenAt = now;
  group.lastRelease = report.release ?? null;
  em.create(ErrorEvent, {
    groupId: group.id,
    at: now,
    release: report.release ?? null,
    source: report.source,
    where: report.where ?? null,
    requestId: report.requestId ?? null,
    actorId: report.actorId ?? null,
    message: captured.message,
    stack: captured.stack ?? null,
    tags: (redact(report.tags ?? {}) as Record<string, unknown>) ?? {},
  });
  await em.flush();
  await em.execute(
    `delete from error_events where group_id = ? and (at < now() - interval '${KEEP_DAYS} days' or id not in
       (select id from error_events where group_id = ? order by at desc limit ${KEEP_PER_GROUP}))`,
    [group.id, group.id],
  );
  if ((isNew || regressed) && group.status !== 'ignored') await alertOwner(app, group, regressed);
}

async function alertOwner(
  app: App,
  group: InferEntity<typeof ErrorGroup>,
  regressed: boolean,
): Promise<void> {
  const fresh = await app.redis.set(
    `${app.keyPrefix}error-alert:${group.id}`,
    '1',
    'EX',
    3600,
    'NX',
  );
  if (!fresh) return;
  try {
    const owners = has(app, 'identity') ? await ownerEmails(app) : [];
    for (const owner of owners) {
      await sendTemplate(
        app,
        'errorAlert',
        {
          title: group.title,
          where: group.where ?? group.source,
          count: group.count,
          regressed,
          link: `${app.env.APE_ADMIN_URL}/operations/errors/${group.id}`,
        },
        { to: owner.email, locale: owner.locale },
      );
    }
  } catch (error) {
    app.log.error({ error: { message: redactText(String(error)) } }, 'error alert not sent');
  }
}
