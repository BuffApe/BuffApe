import {
  type App,
  type Composition,
  defineModule,
  type ResolveSecret,
  startApi,
  startWorker,
} from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OpsService } from './entities.ts';
import ops from './manifest.ts';
import { serviceConfig } from './services.ts';

const demo = defineModule({
  key: 'startup-test',
  description: 'Saved-reference startup regression.',
  services: {
    custom: {
      channel: 'email',
      label: 'custom',
      fields: { token: { label: 'token', secret: true } },
      test: async () => ({ ok: true }),
    },
  },
});
const modules = [ops, demo];

/** The API owns its signal shutdown; invoke only that handler and restore its listeners. */
async function startedApi(
  composition: Composition,
  test: TestApp,
): Promise<{ app: App; stop(): Promise<void> }> {
  const events = ['SIGINT', 'SIGTERM', 'uncaughtException', 'unhandledRejection'] as const;
  const processEvents: NodeJS.EventEmitter = process;
  const before = new Map(events.map((event) => [event, processEvents.listeners(event)]));
  const api = await startApi(composition, {
    ...test.app.env,
    APE_ENV: 'development',
    APE_HOST: '127.0.0.1',
    APE_API_PORT: 0,
  });
  const handler = process
    .listeners('SIGTERM')
    .find((listener) => !before.get('SIGTERM')?.includes(listener));
  return {
    app: api.app,
    async stop() {
      const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
      try {
        if (!handler) throw new Error('The API did not register shutdown');
        await handler.call(process, 'SIGTERM');
      } finally {
        for (const event of events) {
          for (const listener of processEvents.listeners(event)) {
            if (!before.get(event)?.includes(listener))
              processEvents.off(event, listener as (...args: unknown[]) => void);
          }
        }
        exit.mockRestore();
      }
    },
  };
}

describe.each(['api', 'worker'] as const)('a product’s %s startup', (kind) => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules });
  });
  afterAll(async () => {
    await t?.close();
  });
  const start = (composition: Composition) =>
    kind === 'api' ? startedApi(composition, t) : startWorker(composition, t.app.env);
  const store = async (token: string | { ref: string }) => {
    const em = t.app.orm.em.fork();
    await em.upsert(OpsService, {
      key: 'custom',
      enabled: true,
      fields: {},
      secrets: JSON.stringify({ token }),
      changedAt: new Date(),
      changedBy: 'system',
    });
  };
  it('carries the typed resolver to a saved reference at use', async () => {
    await store({ ref: 'host/custom' });
    const resolveSecret = vi
      .fn<ResolveSecret>()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('rotated');
    const composition: Composition = { product: t.app.product, modules, resolveSecret };
    const runtime = await start(composition);
    try {
      expect(resolveSecret).not.toHaveBeenCalled();
      expect(await serviceConfig(runtime.app.ctx(), 'custom')).toEqual({ token: 'first' });
      expect(await serviceConfig(runtime.app.ctx(), 'custom')).toEqual({ token: 'rotated' });
      expect(resolveSecret).toHaveBeenCalledTimes(2);
      expect(resolveSecret).toHaveBeenCalledWith('host/custom', {
        purpose: 'custom.token',
        signal: expect.any(AbortSignal),
      });
    } finally {
      await runtime.stop();
    }
  });
  it('keeps literals working with no resolver', async () => {
    await store(' opaque-literal ');
    const runtime = await start({ product: t.app.product, modules });
    try {
      expect(runtime.app.resolveSecret).toBeUndefined();
      expect(await serviceConfig(runtime.app.ctx(), 'custom')).toEqual({
        token: ' opaque-literal ',
      });
    } finally {
      await runtime.stop();
    }
  });
  it('refuses a restored reference with no resolver', async () => {
    await store({ ref: 'host/custom' });
    const runtime = await start({ product: t.app.product, modules });
    try {
      await expect(serviceConfig(runtime.app.ctx(), 'custom')).rejects.toMatchObject({
        code: 'service_secret_unavailable',
      });
    } finally {
      await runtime.stop();
    }
  });
});
