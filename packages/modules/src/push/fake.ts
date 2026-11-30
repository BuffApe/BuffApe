import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PushTokenKind } from '@buffcore/contracts/push';
import type { App, ModuleManifest, NotificationRecipient } from '@buffcore/server';
import type { PushMessage } from './providers/index.ts';

/**
 * Fake push, while no push service is on outside production: tests keep each message in memory
 * (`fakePushes(app)`), development writes it to `.ape/push` (read at `/dev/push`). It names the
 * tokens it would have reached by ID and kind, never their values.
 */
export interface FakePush extends PushMessage {
  to: NotificationRecipient;
  tokens: { id: string; kind: PushTokenKind }[];
  at: string;
}

const memory = new WeakMap<App, FakePush[]>();
const devDir = () => join(process.cwd(), '.ape', 'push');

/** The pushes fake push kept in this test app, oldest first; clear with `length = 0`. */
export function fakePushes(app: App): FakePush[] {
  const list = memory.get(app) ?? [];
  memory.set(app, list);
  return list;
}

export async function fakeSend(app: App, push: Omit<FakePush, 'at'>): Promise<void> {
  const entry = { ...push, at: new Date().toISOString() };
  if (app.env.APE_ENV === 'test') {
    fakePushes(app).push(entry);
    return;
  }
  await mkdir(devDir(), { recursive: true });
  const name = `${entry.at.replace(/[:.]/g, '-')}-${push.notificationId}.json`;
  await writeFile(join(devDir(), name), JSON.stringify(entry, null, 2));
  app.log.info(
    { push: { notificationId: push.notificationId, file: name } },
    'push written to .ape/push',
  );
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const item = (p: FakePush) =>
  `<li><b>${escapeHtml(p.title)}</b> ${escapeHtml(p.body)}${p.link ? ` <code>${escapeHtml(p.link)}</code>` : ''} <small>to ${p.to.kind} ${escapeHtml(p.to.id)} (${p.tokens.map((t) => t.kind).join(', ')}) ${escapeHtml(p.at.slice(0, 19))}</small></li>`;

/** Development only: read the pushes fake push "sent", newest first. */
export const devPushRoutes: NonNullable<ModuleManifest['plugin']> = async (fastify, app) => {
  if (app.env.APE_ENV !== 'development') return;
  fastify.get('/dev/push', async (_request, reply) => {
    const files = (await readdir(devDir()).catch(() => [] as string[]))
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse()
      .slice(0, 100);
    const pushes = await Promise.all(
      files.map(async (f) => JSON.parse(await readFile(join(devDir(), f), 'utf8')) as FakePush),
    );
    return reply
      .type('text/html')
      .send(
        `<!doctype html><meta charset="utf-8"><title>Push</title><h1>Push</h1><ul>${pushes.map(item).join('') || '<li>None yet.</li>'}</ul>`,
      );
  });
};
