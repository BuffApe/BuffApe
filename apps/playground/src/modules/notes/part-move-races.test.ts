import { runSeeds, uuidv7 } from '@buffcore/db';
import {
  Account,
  AccountMember,
  acceptPart,
  closeAuth,
  MINIMAL,
  offerPart,
  onPartMoved,
  User,
} from '@buffcore/modules/identity';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import product from '../../../buffcore.config.ts';
import { playgroundModules } from '../../app.ts';
import { NoteEntity } from './entity.ts';

describe('a note attachment and a part move serialize on the image', () => {
  let t: TestApp;
  let pause: {
    ready: ReturnType<typeof Promise.withResolvers<number>>;
    resume: ReturnType<typeof Promise.withResolvers<void>>;
  } | null = null;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        ...playgroundModules(product),
        defineModule({
          key: 'paused-note-move',
          description: 'Synthetic pause after moving the image but before committing',
          contributes: [
            onPartMoved.add(async (ctx) => {
              if (!pause) return;
              const [row] = await ctx.em.execute<{ pid: number }[]>(
                'select pg_backend_pid() as pid',
              );
              if (!row) throw new Error('Expected move connection');
              pause.ready.resolve(row.pid);
              await pause.resume.promise;
            }),
          ],
        }),
      ],
      product,
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  async function fixture() {
    const accountId = MINIMAL.account.id;
    const [imageId, toAccountId, recipient] = [uuidv7(), uuidv7(), uuidv7()];
    const em = t.app.orm.em.fork();
    await em.execute(
      `insert into uploads (id, account_id, kind, status, type, created_at, delete_after)
      values (?, ?, 'note_image', 'ready', 'image/png', now(), now() + interval '1 day')`,
      [imageId, accountId],
    );
    em.create(Account, { id: toAccountId, displayId: `A-${toAccountId}`, kind: 'default' });
    em.create(User, {
      id: recipient,
      name: 'Synthetic recipient',
      email: `${recipient}@example.test`,
      emailVerified: true,
    });
    em.create(AccountMember, { accountId: toAccountId, userId: recipient, role: 'owner' });
    const note = em.create(NoteEntity, {
      accountId,
      imageId,
      title: 'Offered',
      body: 'Synthetic content',
    });
    await em.flush();
    const actor = { kind: 'member', id: MINIMAL.member.id, accountIds: [accountId] } as const;
    const recipientCtx = t.app.ctx({
      actor: { kind: 'member', id: recipient, accountIds: [toAccountId] },
    });
    await offerPart(
      t.app.ctx({ actor }),
      accountId,
      { type: 'note', id: note.id },
      {
        email: `${recipient}@example.test`,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    );
    const token = t.app.outbox.at(-1)?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
    if (!token) throw new Error('Expected offer token');
    return { accountId, imageId, toAccountId, note, actor, recipientCtx, token };
  }

  async function waitUntilBlocked(pid: number) {
    await vi.waitFor(
      async () => {
        const [row] = await t.app.orm.em
          .fork()
          .execute<{ blocked: number }[]>(
            'select count(*)::int as blocked from pg_stat_activity where ? = any(pg_blocking_pids(pid)) and datname = current_database()',
            [pid],
          );
        expect(row?.blocked).toBeGreaterThan(0);
      },
      { timeout: 2_000, interval: 20 },
    );
  }

  it('refuses an old-account attachment when the move holds the image first', async () => {
    const f = await fixture();
    const gate = { ready: Promise.withResolvers<number>(), resume: Promise.withResolvers<void>() };
    pause = gate;
    const accepting = acceptPart(f.recipientCtx, f.token, f.toAccountId);
    void accepting.catch(() => undefined);
    const writing = Promise.withResolvers<Awaited<ReturnType<typeof t.server.inject>>>();
    try {
      const pid = await Promise.race([
        gate.ready.promise,
        accepting.then(() => {
          throw new Error('Expected move pause');
        }),
      ]);
      void t.server
        .inject({
          method: 'POST',
          url: '/v1/notes',
          headers: { ...actAs(f.actor), 'accept-language': 'es' },
          payload: { body: 'Synthetic attachment during move', imageId: f.imageId },
        })
        .then(writing.resolve, writing.reject);
      await waitUntilBlocked(pid);
    } finally {
      gate.resume.resolve();
      await accepting;
      pause = null;
    }
    const response = await writing.promise;
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'image_not_found',
      message: 'Esa imagen no es una de las subidas de esta cuenta.',
    });
    const em = t.app.orm.em.fork();
    expect(await em.count(NoteEntity, { imageId: f.imageId })).toBe(1);
    expect(await em.findOneOrFail(NoteEntity, { id: f.note.id })).toMatchObject({
      accountId: f.toAccountId,
    });
  });

  it('refuses the move when an attachment holds the image first', async () => {
    const f = await fixture();
    let accepting: Promise<void> | undefined;
    await t.app.orm.em.fork().transactional(async (em) => {
      await em.execute('select id from uploads where id = ? for update', [f.imageId]);
      const [row] = await em.execute<{ pid: number }[]>('select pg_backend_pid() as pid');
      if (!row) throw new Error('Expected attachment connection');
      em.create(NoteEntity, {
        accountId: f.accountId,
        imageId: f.imageId,
        title: 'Concurrent',
        body: 'Synthetic attachment',
      });
      await em.flush();
      accepting = acceptPart(f.recipientCtx, f.token, f.toAccountId);
      void accepting.catch(() => undefined);
      await waitUntilBlocked(row.pid);
    });
    await expect(accepting).rejects.toMatchObject({
      code: 'part_not_movable',
      status: 409,
      messageKey: 'notes.errors.sharedImage',
    });
    const em = t.app.orm.em.fork();
    expect(await em.count(NoteEntity, { imageId: f.imageId, accountId: f.accountId })).toBe(2);
    expect(await em.findOneOrFail(NoteEntity, { id: f.note.id })).toMatchObject({
      accountId: f.accountId,
    });
    const [offer] = await em.execute<{ accepted_at: Date | null }[]>(
      'select accepted_at from part_offers where part_id = ?',
      [f.note.id],
    );
    expect(offer?.accepted_at).toBeNull();
  });
});
