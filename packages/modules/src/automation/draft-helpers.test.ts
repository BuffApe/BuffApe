import * as server from '@buffcore/server';
import { AppError, type Ctx } from '@buffcore/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ai from '../ai/index.ts';
import * as actions from './action-tools.ts';
import { proposeReply, queueDraft, writeReply } from './draft-helpers.ts';
import * as playbooks from './playbooks.ts';

const context = () =>
  ({
    em: { execute: vi.fn().mockResolvedValue([]) },
    app: { product: { locales: [] } },
    log: { warn: vi.fn() },
  }) as unknown as Ctx;

describe('shared reply drafting failures', () => {
  afterEach(() => vi.restoreAllMocks());

  it('queues behind the lock as system, defaulting to English with no product locale', async () => {
    const ctx = context();
    const enqueue = vi.spyOn(server, 'enqueue').mockResolvedValue('job');
    await queueDraft(ctx, 'item', 'automation.draft_conversation');
    expect(ctx.em.execute).toHaveBeenNthCalledWith(1, 'select pg_advisory_xact_lock(hashtext(?))', [
      'automation_draft:item',
    ]);
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: { kind: 'system', id: 'system' },
        locale: 'en',
        em: ctx.em,
      }),
      'automation.draft_conversation',
      { itemId: 'item' },
      { key: 'item' },
    );
  });

  it('propagates a broken playbook service without calling AI', async () => {
    const broken = new Error('playbooks unavailable');
    vi.spyOn(playbooks, 'playbook').mockRejectedValue(broken);
    const run = vi.spyOn(ai, 'run');
    await expect(writeReply(context(), 'purpose', {})).rejects.toBe(broken);
    expect(run).not.toHaveBeenCalled();
  });

  it('propagates other application errors from playbooks too', async () => {
    const broken = new AppError('bad_request');
    vi.spyOn(playbooks, 'playbook').mockRejectedValue(broken);
    await expect(writeReply(context(), 'purpose', {})).rejects.toBe(broken);
  });

  it('propagates unexpected AI errors so the job can retry', async () => {
    vi.spyOn(playbooks, 'playbook').mockRejectedValue(new AppError('not_found'));
    const broken = new Error('unexpected failure');
    vi.spyOn(ai, 'run').mockRejectedValue(broken);
    await expect(writeReply(context(), 'purpose', {})).rejects.toBe(broken);
  });

  it('logs no message text when the AI input check refuses the input', async () => {
    vi.spyOn(playbooks, 'playbook').mockRejectedValue(new AppError('not_found'));
    vi.spyOn(ai, 'run').mockRejectedValue(new ai.AiInputRejected('refused'));
    const ctx = context();
    expect(await writeReply(ctx, 'purpose', { conversationText: 'private words' })).toBeNull();
    expect(ctx.log.warn).toHaveBeenCalledWith({ purpose: 'purpose' }, expect.any(String));
    expect(JSON.stringify(vi.mocked(ctx.log.warn).mock.calls)).not.toContain('private words');
  });

  it('does not propose a null reply', async () => {
    const propose = vi.spyOn(actions, 'proposeAction');
    expect(
      await proposeReply(context(), 'purpose', 'box.reply', 'item', { reply: null, rule: null }),
    ).toBe('declined');
    expect(propose).not.toHaveBeenCalled();
  });

  it('propagates proposal failures other than an agent rule refusal', async () => {
    const broken = new Error('proposal failed');
    vi.spyOn(actions, 'proposeAction').mockRejectedValue(broken);
    await expect(
      proposeReply(context(), 'purpose', 'box.reply', 'item', { reply: 'Thanks.', rule: null }),
    ).rejects.toBe(broken);
  });

  it('propagates other application errors from proposing too', async () => {
    const broken = new AppError('forbidden');
    vi.spyOn(actions, 'proposeAction').mockRejectedValue(broken);
    await expect(
      proposeReply(context(), 'purpose', 'box.reply', 'item', { reply: 'Thanks.', rule: null }),
    ).rejects.toBe(broken);
  });
});
