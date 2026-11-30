import { afterAll, describe, expect, it, vi } from 'vitest';
import { type App, createApp } from './app.ts';
import { type Composition, defineApp } from './compose.ts';
import type { ResolveSecret } from './index.ts';
import { createTestApp, type TestApp } from './testing.ts';

describe('the host secret resolver', () => {
  let test: TestApp;
  const apps: App[] = [];
  afterAll(async () => {
    for (const app of apps) await app.close();
    await test?.close();
  });
  it('injects each App’s own resolver without wrapping or sharing it', async () => {
    test = await createTestApp({ modules: [] });
    const first: ResolveSecret = vi.fn(async () => 'first');
    const second: ResolveSecret = vi.fn(async () => 'second');
    const composition: Composition = defineApp({
      product: test.app.product,
      modules: [],
      resolveSecret: first,
    });
    expect(composition.resolveSecret).toBe(first);
    for (const resolveSecret of [first, second]) {
      apps.push(
        await createApp({
          product: test.app.product,
          env: test.app.env,
          modules: [],
          resolveSecret,
        }),
      );
    }
    expect(test.app.resolveSecret).toBeUndefined();
    expect(apps[0]?.resolveSecret).toBe(first);
    expect(apps[1]?.resolveSecret).toBe(second);
  });
});
