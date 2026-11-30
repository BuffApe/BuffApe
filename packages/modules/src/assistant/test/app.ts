import { ok, route } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { type Actor, type BoundRoute, defineModule, handle } from '@buffcore/server';
import { createTestApp } from '@buffcore/server/testing';
import { vi } from 'vitest';
import { z } from 'zod';
import { aiModule, type Fixture } from '../../ai/index.ts';
import audit from '../../audit/manifest.ts';
import { automationModule } from '../../automation/index.ts';
import { connectModule } from '../../connect/manifest.ts';
import { Operator, User } from '../../identity/entities.ts';
import { identityModule } from '../../identity/manifest.ts';
import { inboxModule } from '../../inbox/manifest.ts';
import { privacyModule } from '../../privacy/manifest.ts';
import rules from '../../rules/manifest.ts';
import { assistantModule } from '../manifest.ts';

export const owner: Actor = { kind: 'operator', id: uuidv7(), roles: ['owner'] };
export const support: Actor = { kind: 'operator', id: uuidv7(), roles: ['support'] };
export const readHealth = vi.fn(async () => ({ secret: 'HEALTH_VALUE_KEPT_OUT' }));
export const readContent = vi.fn(async () => ({ secret: 'CONTENT_VALUE_KEPT_OUT' }));
export const write = vi.fn(async () => ({ ok: true as const }));
const read = (name: string, roles: string[], extra = {}) =>
  route({
    method: 'GET',
    path: `/v1/admin/library/${name}`,
    name,
    roles,
    response: z.unknown(),
    description: `Read the library's ${name} records, for testing operator-scoped assistant access.`,
    mcp: true,
    ...extra,
  });
const action = route({
  method: 'POST',
  path: '/v1/admin/library/send',
  name: 'send',
  roles: ['support'],
  mcp: true,
  action: { risk: 'low' },
  body: z.object({ text: z.string().min(1) }),
  response: ok,
  description:
    'Send a library message with the provided text. This action must never run during an ask.',
});
const ownerAction = route({
  ...action,
  name: 'owner_send',
  path: '/v1/admin/library/owner-send',
  roles: ['owner'],
});
const closedAction = route({
  ...action,
  mcp: undefined,
  name: 'closed_send',
  path: '/v1/admin/library/closed-send',
});
const healthAction = route({
  ...action,
  name: 'health_send',
  path: '/v1/admin/library/health-send',
  carries: ['health'],
});
const contentAction = route({
  ...action,
  name: 'content_send',
  path: '/v1/admin/library/content-send',
  carries: ['content'],
});
export const library = defineModule({
  key: 'library',
  description: 'Synthetic library for assistant access tests.',
  routes: [
    handle(read('public', ['support']), async () => ({ count: 3 })),
    handle(read('owner', ['owner']), async () => ({ count: 4 })),
    handle(read('audited', ['support'], { audit: 'sensitive-read' }), async () => ({ count: 5 })),
    handle(read('health', ['support'], { carries: ['health'] }), readHealth),
    handle(read('content', ['support'], { carries: ['content'] }), readContent),
    handle(read('closed', ['support'], { mcp: undefined }), async () => ({ closed: true })),
    ...[action, ownerAction, closedAction, healthAction, contentAction].map((r) =>
      handle(r, write),
    ),
  ],
});

export const output = { text: 'There are three books.', plan: null };
export async function assistantApp(
  fixtures: readonly Fixture[],
  enabled = true,
  allowOut: string[] = [],
  extra: BoundRoute[] = [],
) {
  const t = await createTestApp({
    product: {
      features: ['ai', 'automation', 'api-keys', ...(enabled ? ['assistant' as const] : [])],
      connect: { allowOut },
    },
    modules: [
      identityModule({ roles: ['support'] }),
      audit,
      inboxModule(),
      privacyModule(),
      rules,
      aiModule({
        classes: { assistant: { providers: ['anthropic'], receives: ['content'], personal: true } },
        profiles: {
          'assistant.ask': {
            runtime: 'direct',
            candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
            instructions: 'v1',
            limits: { maxSteps: 5, maxOutputTokens: 2000, timeoutMs: 5000 },
          },
        },
        fixtures: { 'assistant.ask': fixtures },
      }),
      connectModule(),
      automationModule({
        classes: {
          'ops.weekly_summary': '',
          'support.draft_reply': '',
        },
      }),
      ...(enabled ? [assistantModule({ class: 'assistant' })] : []),
      { ...library, routes: [...(library.routes ?? []), ...extra] },
    ],
  });
  const em = t.app.orm.em.fork();
  for (const [i, actor] of [owner, support].entries()) {
    em.create(User, {
      id: actor.id,
      name: `Tester ${i}`,
      email: `test${i}@example.test`,
      emailVerified: true,
      twoFactorEnabled: true,
    });
    em.create(Operator, { userId: actor.id, roles: [...(actor.roles ?? [])] });
  }
  await em.flush();
  return t;
}
