import type { AssistantOutput } from '@buffcore/contracts/automation';
import type { App, Ctx } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { aiModule } from '../ai/manifest.ts';
import { assistantModule } from './manifest.ts';
import { checkPlan } from './plan.ts';
import { library, owner, support, write } from './test/app.ts';
import { assistantTools } from './tools.ts';

function context(actor = support): Ctx {
  const app = {
    modules: [
      aiModule({
        classes: { assistant: { providers: ['anthropic'], receives: ['content'] } },
        profiles: {},
      }),
      assistantModule({ class: 'assistant' }),
    ],
    composition: {
      actions: new Map(
        (library.routes ?? []).map((found) => {
          const key = `library.${found.route.name}`;
          return [key, { ...found, key, module: 'library' }];
        }),
      ),
    },
    product: {},
  } as unknown as App;
  return { app, actor } as Ctx;
}

describe('assistant access gates without infrastructure', () => {
  it('offers exactly the permitted reads to each operator', () => {
    expect(Object.keys(assistantTools(context(), []))).toEqual([
      'library_public',
      'library_audited',
    ]);
    expect(Object.keys(assistantTools(context(owner), []))).toEqual([
      'library_public',
      'library_owner',
      'library_audited',
    ]);
  });
  it('requires both the class and allowOut to receive a kind, for reads and plans', () => {
    const ctx = context();
    expect(Object.keys(assistantTools(ctx, []))).not.toContain('library_content');
    const step = {
      actionKey: 'library.content_send',
      input: { body: { text: 'Hello' } },
      summary: 'Draft',
      when: { kind: 'now' as const },
    };
    expect(checkPlan(ctx, { title: 'Draft', steps: [step] })?.steps[0]?.reason).toBe('carries');
    ctx.app.product = { ...ctx.app.product, connect: { allowOut: ['content', 'health'] } };
    expect(Object.keys(assistantTools(ctx, []))).toContain('library_content');
    expect(Object.keys(assistantTools(ctx, []))).not.toContain('library_health');
    expect(checkPlan(ctx, { title: 'Draft', steps: [step] })?.steps[0]?.reason).toBeNull();
  });
  it('validates each step while leaving every action uncalled', () => {
    const steps: NonNullable<AssistantOutput['plan']>['steps'] = [
      ['library.send', { body: { text: 'Hello' } }],
      ['library.owner_send', { body: { text: 'Hello' } }],
      ['library.send', { body: { text: 4 } }],
      ['library.closed_send', {}],
      ['library.health_send', {}],
      ['library.public', {}],
    ].map(([actionKey, input]) => ({
      actionKey,
      input,
      summary: 'A draft',
      when: { kind: 'now' },
    })) as NonNullable<AssistantOutput['plan']>['steps'];
    expect(checkPlan(context(), { title: 'Draft', steps })?.steps.map((s) => s.reason)).toEqual([
      null,
      'unreachable',
      'bad_input',
      'closed',
      'carries',
      'not_action',
    ]);
    expect(checkPlan(context(), null)).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });
});
