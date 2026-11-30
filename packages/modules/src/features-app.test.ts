import { defineProduct } from '@buffcore/config';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from './identity/auth.ts';
import { buffcoreModules } from './index.ts';

/**
 * v0.6's features turned on together, before their slices fill them: the app starts, migrates and
 * serves as before. Until main names 0.6.0, the product pins it itself.
 */
describe('an app with the v0.6 features on, still empty', () => {
  const product = defineProduct({
    name: 'ops',
    buffcore: '0.6.0',
    platforms: ['web'],
    locales: ['en', 'es'],
    features: ['ai', 'automation', 'analytics', 'api-keys', 'mcp-server', 'ai-gateway'],
    connect: { allowOut: [] },
  });
  let t: TestApp;
  beforeAll(async () => {
    const modules = buffcoreModules(product, {
      ai: { classes: { internal: { providers: ['anthropic'] } }, profiles: {} },
      automation: {
        classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
      },
      aiGateway: { class: 'internal' },
    });
    t = await createTestApp({ modules, product });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('composes them after the core and serves as before', async () => {
    expect(t.app.modules.map((m) => m.key).slice(-5)).toEqual([
      'ai',
      'automation',
      'analytics',
      'connect',
      'gateway',
    ]);
    expect((await t.server.inject({ url: '/v1/me' })).statusCode).toBe(401);
    expect((await t.server.inject({ url: '/health' })).statusCode).toBe(200);
  });
});
