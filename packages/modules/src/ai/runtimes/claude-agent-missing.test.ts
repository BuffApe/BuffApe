import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { agent } from '../agent.ts';
import { AiCall } from '../entities.ts';
import { aiModule } from '../manifest.ts';

// A product without @anthropic-ai/claude-agent-sdk installed: the import fails as Node's would.
vi.mock('@anthropic-ai/claude-agent-sdk', () => {
  throw Object.assign(new Error("Cannot find package '@anthropic-ai/claude-agent-sdk'"), {
    code: 'ERR_MODULE_NOT_FOUND',
  });
});

const MODEL = 'claude-opus-5-5';
const MISSING =
  "claude-agent needs @anthropic-ai/claude-agent-sdk: add it to the product's dependencies";
const review = {
  key: 'demo.review',
  class: 'authoring',
  kind: 'agent',
  instructions: { v1: 'Review it.' },
} as const;
const demo = defineModule({
  key: 'demo',
  description: 'A product module with an agent on the Claude Agent SDK.',
  purposes: [review],
});
const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    'demo.review': {
      runtime: 'claude-agent',
      candidates: [{ provider: 'anthropic', model: MODEL }],
      instructions: 'v1',
      limits: { maxOutputTokens: 400, timeoutMs: 4000 },
    },
  },
});

describe('the claude-agent runtime without the SDK installed', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [ai, demo],
      env: { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1', ANTHROPIC_API_KEY: 'sk-ant-test-key' },
    });
  });
  afterAll(async () => {
    await t?.close();
  });

  it('fails the attempt as an error naming the package to install, so a fallback can answer', async () => {
    const ctx = { ...t.app.ctx(), job: { name: 'demo.review_set', key: 'job-1' } };
    await expect(agent(ctx, { purpose: 'demo.review', input: {} })).rejects.toThrow(MISSING);
    const [row] = await t.app.orm.em.fork().find(AiCall, { requestId: ctx.requestId });
    expect(row).toMatchObject({ status: 'error', runtime: 'claude-agent', model: MODEL });
    expect(row?.error).toContain(MISSING);
  });
});
