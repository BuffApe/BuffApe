import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineProduct } from '@buffcore/config';
import { ok, route, zId } from '@buffcore/contracts';
import { getInboxItem } from '@buffcore/contracts/inbox';
import { runSeeds, uuidv7 } from '@buffcore/db';
import * as server from '@buffcore/server';
import { AppError, type Ctx, defineExtension, handle } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import {
  askForDraft,
  type ConversationMessage,
  closeItem,
  findItem,
  inboxKinds,
  onMessage,
  openItem,
  updateDetail,
} from '../inbox/index.ts';
import { buffcoreModules } from '../index.ts';
import { setSwitch } from '../ops/switches.ts';
import { saveRules } from '../rules/index.ts';
import { changeDial } from './dials.ts';
import { DRAFT_CONVERSATION, draftConversationJob } from './draft-conversation.ts';
import { readDraft } from './drafts.ts';
import * as playbookStore from './playbooks.ts';
import { conversationAi, REPLY, RULE, WORDS } from './test/conversation-ai.ts';

const actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] } as const;
const headers = actAs(actor);
const messages = new Map<string, ConversationMessage[]>();
const readMessages = vi.fn(
  async (_ctx: Ctx, item: { id: string; ref: string }) => messages.get(item.ref) ?? [],
);
const sendReply = vi.fn(async () => ({ ok: true as const }));
const heard = vi.fn(async (_ctx: Ctx, _message: { itemId: string }) => {});
const reply = route({
  method: 'POST',
  path: '/v1/ext/box/reply/:itemId',
  name: 'reply',
  params: z.object({ itemId: zId }),
  body: z.object({ text: z.string() }),
  response: ok,
  action: { risk: 'high' },
  mcp: true,
  description:
    'Send the next reply for this inbox item through the test extension. A person edits and approves the reply before it reaches the contact.',
});
const conversation = { messages: readMessages, reply: 'box.reply', holds: ['content'] };
const extension = defineExtension({
  key: 'box',
  description: 'Test conversations with messages held by the extension.',
  reads: ['content', 'contact'],
  offers: ['box.reply'],
  routes: [handle(reply, sendReply)],
  contributes: [
    inboxKinds.add({
      'box.thread': { conversation },
      'box.held': { conversation: { ...conversation, holds: ['content', 'contact'] } },
      'box.broken': { conversation: { ...conversation, reply: 'box.missing' } },
      'box.plain': {},
    }),
    onMessage.add(heard),
  ],
});

describe('conversation reply drafts from an extension', () => {
  let t: TestApp;
  let playbooks: string;
  const ctx = () => t.app.ctx({ actor });
  const item = (id: string) => findItem(ctx(), id);
  const drafts = (id: string) =>
    ctx().em.execute<{ id: string }[]>(
      "select id from inbox_items where kind = 'ai_draft' and ref = ?",
      [`item:${id}`],
    );
  const calls = () =>
    ctx().em.execute<{ input: unknown; status: string }[]>(
      'select input, status from ai_calls where purpose = ?',
      [DRAFT_CONVERSATION],
    );
  const jobs = () =>
    ctx().em.execute<{ key: string; payload: unknown; actor: unknown; locale: string }[]>(
      'select key, payload, actor, locale from buffcore_jobs where name = ?',
      [DRAFT_CONVERSATION],
    );
  const open = async (kind = 'box.thread', texts = [WORDS]) => {
    const ref = `box:${uuidv7()}`;
    messages.set(
      ref,
      texts.map((text, i) => ({
        id: `message-${i}`,
        from: i % 2 ? 'team' : 'contact',
        text,
        at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      })),
    );
    return ctx().em.transactional((em) =>
      openItem(
        { ...ctx(), em },
        {
          kind,
          ref,
          subject: 'Conversation',
          detail: { extensionKey: 'kept' },
        },
      ),
    );
  };
  const ask = (id: string) => ctx().em.transactional((em) => askForDraft({ ...ctx(), em }, id));

  beforeAll(async () => {
    playbooks = await mkdtemp(join(tmpdir(), 'buffcore-se1-'));
    await writeFile(join(playbooks, 'support.md'), `# Support\n\n- ${RULE.text}\n`);
    const product = defineProduct({
      name: 'conversation-test',
      buffcore: '0.6.0',
      platforms: ['web'],
      locales: ['en', 'es'],
      features: ['ai', 'automation'],
      extensions: { box: { package: '@test/box', reads: ['content', 'contact'] } },
    });
    t = await createTestApp({
      product,
      modules: [
        ...buffcoreModules(product, {
          ai: conversationAi,
          automation: {
            classes: { 'support.draft_reply': 'support', 'ops.weekly_summary': 'support' },
            playbooksDir: playbooks,
          },
        }),
        extension,
      ],
    });
    await runSeeds(ctx().em, 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
    await rm(playbooks, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await drainJobs(t.app);
    await ctx().em.execute('delete from ai_calls');
    readMessages.mockClear();
    sendReply.mockClear();
    heard.mockClear();
  });

  it('returns ordered extension messages and audits the read before loading them', async () => {
    const opened = await open('box.thread', [WORDS, 'Lo revisamos.', 'Gracias.']);
    readMessages.mockImplementationOnce(async (readCtx, row) => {
      expect(
        await readCtx.em.execute('select action from audit_log where object_id = ?', [row.id]),
      ).toEqual([expect.objectContaining({ action: 'inbox.get_item' })]);
      return messages.get(row.ref) ?? [];
    });
    const res = await t.server.inject({ url: `/v1/admin/inbox/${opened.id}`, headers });
    expect(res.statusCode).toBe(200);
    const row = await item(opened.id);
    expect(getInboxItem.response.parse(res.json())).toMatchObject({
      audited: true,
      conversation: { messages: messages.get(row?.ref ?? '') },
    });
    const plain = await open('box.plain');
    const plainRes = await t.server.inject({ url: `/v1/admin/inbox/${plain.id}`, headers });
    expect(plainRes.json()).toMatchObject({ audited: false });
    expect(plainRes.json()).not.toHaveProperty('conversation');
  });

  it('queues once per item as system, then waits with the fixture reply and cited rule', async () => {
    const a = await open();
    const b = await open();
    await ask(a.id);
    await ask(a.id);
    await ask(b.id);
    expect(heard).toHaveBeenCalledTimes(3);
    expect(await jobs()).toEqual(
      expect.arrayContaining(
        [a, b].map(({ id }) => ({
          key: id,
          payload: { itemId: id },
          actor: { kind: 'system', id: 'system' },
          locale: 'en',
        })),
      ),
    );
    expect(await jobs()).toHaveLength(2);
    expect((await item(a.id))?.detail).toMatchObject({ drafting: true });
    await drainJobs(t.app);
    for (const { id } of [a, b]) {
      const [draft] = await drafts(id);
      expect(await readDraft(ctx(), draft?.id ?? '')).toMatchObject({
        action: 'box.reply',
        caller: { kind: 'agent', id: DRAFT_CONVERSATION },
        rule: RULE,
        input: { params: { itemId: id }, body: { text: REPLY } },
      });
      expect((await item(id))?.detail).toEqual({ extensionKey: 'kept' });
    }
    expect(sendReply).not.toHaveBeenCalled();
    expect(await calls()).toEqual([
      expect.objectContaining({
        input: { conversationText: '[redacted]', playbook: expect.stringContaining(RULE.text) },
      }),
      expect.objectContaining({
        input: { conversationText: '[redacted]', playbook: expect.stringContaining(RULE.text) },
      }),
    ]);
    expect(JSON.stringify(await calls())).not.toContain(WORDS);
  });

  it('rolls back queue writes with the contact message transaction or a failing hook answer', async () => {
    const opened = await open();
    const em = ctx().em;
    await expect(
      em.transactional(async (tx) => {
        await askForDraft({ ...ctx(), em: tx }, opened.id);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await jobs()).toEqual([]);
    expect((await item(opened.id))?.detail).not.toHaveProperty('drafting');
    heard.mockRejectedValueOnce(new Error('hook failed'));
    await expect(ask(opened.id)).rejects.toThrow('hook failed');
    expect(await jobs()).toEqual([]);
    expect((await item(opened.id))?.detail).not.toHaveProperty('drafting');
  });

  it('records off before reading messages when agents are refused', async () => {
    await changeDial(ctx(), 'box.reply', 'off');
    const opened = await open();
    await ask(opened.id);
    await drainJobs(t.app);
    await saveRules(ctx(), 'box.reply', []);
    expect((await item(opened.id))?.detail).toEqual({ extensionKey: 'kept', noDraft: 'off' });
    expect(await drafts(opened.id)).toEqual([]);
    expect(await calls()).toEqual([]);
    expect(readMessages).not.toHaveBeenCalled();
  });

  it('keeps the conversation from AI when the class cannot receive every sensitive kind', async () => {
    const opened = await open('box.held');
    await ask(opened.id);
    await drainJobs(t.app);
    expect((await item(opened.id))?.detail).toEqual({ extensionKey: 'kept', noDraft: 'kept' });
    expect(await drafts(opened.id)).toEqual([]);
    expect(await calls()).toEqual([]);
    expect(readMessages).not.toHaveBeenCalled();
  });

  it('records off if the reply rule refuses agents after drafting starts', async () => {
    const opened = await open();
    readMessages.mockImplementationOnce(async (_readCtx, row) => {
      await saveRules(ctx(), 'box.reply', [{ who: ['agents'], do: 'refuse' }]);
      return messages.get(row.ref) ?? [];
    });
    await ask(opened.id);
    await drainJobs(t.app);
    await saveRules(ctx(), 'box.reply', []);
    expect((await item(opened.id))?.detail).toEqual({ extensionKey: 'kept', noDraft: 'off' });
    expect(await drafts(opened.id)).toEqual([]);
    expect(await calls()).toHaveLength(1);
    expect(sendReply).not.toHaveBeenCalled();
  });

  it('skips closed, missing and non-conversation items, clearing drafting', async () => {
    const closed = await open();
    const plain = await open('box.plain');
    await ask(closed.id);
    await ask(plain.id);
    await ask(uuidv7());
    await closeItem(ctx(), closed.id, { resolution: 'answered' });
    await drainJobs(t.app);
    for (const { id } of [closed, plain]) {
      expect(await drafts(id)).toEqual([]);
      expect((await item(id))?.detail).toEqual({ extensionKey: 'kept' });
    }
    expect(await calls()).toEqual([]);
    expect(readMessages).not.toHaveBeenCalled();
  });

  it('declines null replies, rejected input and a switched-off purpose', async () => {
    const empty = await open('box.thread', []);
    const address = await open('box.thread', ['Write to bo@example.test']);
    for (const { id } of [empty, address]) await ask(id);
    await drainJobs(t.app);
    await setSwitch(ctx(), DRAFT_CONVERSATION, true);
    const killed = await open();
    await ask(killed.id);
    await drainJobs(t.app);
    await setSwitch(ctx(), DRAFT_CONVERSATION, false);
    for (const { id } of [empty, address, killed]) {
      expect((await item(id))?.detail).toEqual({ extensionKey: 'kept', noDraft: 'declined' });
      expect(await drafts(id)).toEqual([]);
    }
    expect((await calls()).map((r) => r.status)).toEqual(['ok', 'killed']);
  });

  it('drafts without a playbook or citation, and a new draft clears an old noDraft reason', async () => {
    const missing = vi
      .spyOn(playbookStore, 'playbook')
      .mockRejectedValueOnce(new AppError('not_found'));
    const opened = await open('box.thread', ['No rule.']);
    await updateDetail(ctx(), opened.id, { noDraft: 'declined' });
    await ask(opened.id);
    await drainJobs(t.app);
    const [draft] = await drafts(opened.id);
    expect(await readDraft(ctx(), draft?.id ?? '')).toMatchObject({ rule: null });
    expect((await calls())[0]?.input).toEqual({ conversationText: '[redacted]', playbook: null });
    expect((await item(opened.id))?.detail).toEqual({ extensionKey: 'kept' });
    missing.mockRestore();
  });

  it('fails a misconfigured reply action and still clears drafting', async () => {
    const opened = await open('box.broken');
    await updateDetail(ctx(), opened.id, { drafting: true });
    // Invoke directly to inspect the finally writes, without the worker rolling the failed job back.
    await expect(draftConversationJob.run({ itemId: opened.id }, ctx())).rejects.toThrow(
      'not an action offered',
    );
    expect((await item(opened.id))?.detail).not.toHaveProperty('drafting');
  });

  it('refuses a reply route that is not an offered write action', async () => {
    const opened = await open();
    const found = server.findRoute(t.app, 'box.reply');
    expect(found).toBeDefined();
    const find = vi.spyOn(server, 'findRoute');
    for (const change of [{ action: undefined }, { mcp: false }]) {
      find.mockReturnValueOnce({
        ...found,
        route: { ...found?.route, ...change },
      } as server.FoundRoute);
      await expect(draftConversationJob.run({ itemId: opened.id }, ctx())).rejects.toThrow(
        'not an action offered',
      );
    }
    find.mockRestore();
    expect(readMessages).not.toHaveBeenCalled();
  });
});
