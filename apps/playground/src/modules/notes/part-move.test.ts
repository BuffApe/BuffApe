import { runSeeds, uuidv7 } from '@buffcore/db';
import {
  Account,
  AccountMember,
  acceptPart,
  closeAuth,
  holdsRight,
  MINIMAL,
  offerPart,
  onPartMoved,
  User,
} from '@buffcore/modules/identity';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import product from '../../../buffcore.config.ts';
import { playgroundModules } from '../../app.ts';
import { NoteEntity } from './entity.ts';

describe('the playground moves a note to its new Owner’s account', () => {
  let t: TestApp;
  let failMove = false;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        ...playgroundModules(product),
        defineModule({
          key: 'move-observer',
          description: 'Synthetic failure after moving a note',
          contributes: [
            onPartMoved.add(async () => {
              if (failMove) throw new Error('move failed');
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

  it('moves the note, retains its content, ends old rights and permits only the new account to delete it', async () => {
    const accountId = MINIMAL.account.id;
    const [toAccountId, recipient, manager] = [uuidv7(), uuidv7(), uuidv7()];
    const em = t.app.orm.em.fork();
    const imageId = uuidv7();
    await em.execute(
      `insert into uploads (id, account_id, kind, status, type, created_at, delete_after)
       values (?, ?, 'note_image', 'ready', 'image/png', now(), now() + interval '1 day')`,
      [imageId, accountId],
    );
    em.create(Account, { id: toAccountId, displayId: `A-${toAccountId}`, kind: 'default' });
    for (const id of [recipient, manager])
      em.create(User, {
        id,
        name: 'Synthetic Person',
        email: `${id}@example.test`,
        emailVerified: true,
      });
    em.create(AccountMember, { accountId: toAccountId, userId: recipient, role: 'owner' });
    const note = em.create(NoteEntity, {
      accountId,
      imageId,
      title: 'Move me',
      body: 'Synthetic content',
    });
    const other = em.create(NoteEntity, { accountId, title: 'Stay here', body: 'Other content' });
    const part = { type: 'note', id: note.id };
    em.create(AccountMember, {
      accountId,
      userId: manager,
      role: '',
      rights: [{ gives: 'notes.delete_note', part }],
    });
    await em.flush();
    const oldActor = { kind: 'member', id: MINIMAL.member.id, accountIds: [accountId] } as const;
    const newActor = { kind: 'member', id: recipient, accountIds: [toAccountId] } as const;
    const oldCtx = t.app.ctx({ actor: oldActor });
    const newCtx = t.app.ctx({ actor: newActor });
    expect(
      (await t.server.inject({ url: `/v1/uploads/${imageId}`, headers: actAs(oldActor) }))
        .statusCode,
    ).toBe(200);
    await offerPart(oldCtx, accountId, part, {
      email: `${recipient}@example.test`,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const token = t.app.outbox.at(-1)?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
    if (!token) throw new Error('Expected offer token in fake email');
    failMove = true;
    await expect(acceptPart(newCtx, token, toAccountId)).rejects.toThrow('move failed');
    expect(await t.app.orm.em.fork().findOneOrFail(NoteEntity, { id: note.id })).toMatchObject({
      accountId,
    });
    expect(
      (await t.server.inject({ url: `/v1/uploads/${imageId}`, headers: actAs(oldActor) }))
        .statusCode,
    ).toBe(200);
    expect(
      (await t.server.inject({ url: `/v1/uploads/${imageId}`, headers: actAs(newActor) }))
        .statusCode,
    ).toBe(404);
    failMove = false;
    await acceptPart(newCtx, token, toAccountId);
    const moved = await t.app.orm.em.fork().findOneOrFail(NoteEntity, { id: note.id });
    expect(moved).toMatchObject({ accountId: toAccountId, title: note.title, body: note.body });
    expect(
      (await t.server.inject({ url: `/v1/uploads/${imageId}`, headers: actAs(oldActor) }))
        .statusCode,
    ).toBe(404);
    const image = await t.server.inject({
      url: `/v1/uploads/${imageId}`,
      headers: actAs(newActor),
    });
    expect(image.statusCode).toBe(200);
    expect(image.json()).toMatchObject({ id: imageId, accountId: toAccountId, profileId: null });
    expect(await t.app.orm.em.fork().findOneOrFail(NoteEntity, { id: other.id })).toMatchObject({
      accountId,
    });
    expect(await holdsRight(t.app.ctx({ actor: oldActor }), 'notes.delete_note', part)).toBe(false);
    expect(
      await holdsRight(
        t.app.ctx({ actor: { kind: 'member', id: manager, rightsOnlyAccountIds: [accountId] } }),
        'notes.delete_note',
        part,
      ),
    ).toBe(false);
    expect(await holdsRight(t.app.ctx({ actor: newActor }), 'notes.delete_note', part)).toBe(true);
    expect(
      await t.app.orm.em.fork().findOneOrFail(AccountMember, { accountId, userId: manager }),
    ).toMatchObject({ rights: [] });
    const remove = (actor: typeof oldActor | typeof newActor, id: string) =>
      t.server.inject({ method: 'DELETE', url: `/v1/notes/${id}`, headers: actAs(actor) });
    expect((await remove(oldActor, note.id)).statusCode).toBe(403);
    expect((await remove(newActor, other.id)).statusCode).toBe(403);
    expect((await remove(newActor, note.id)).statusCode).toBe(200);
  });

  it('refuses a profile note at offer time, with a clear localized reason and no email or offer', async () => {
    const em = t.app.orm.em.fork();
    const note = em.create(NoteEntity, {
      accountId: MINIMAL.account.id,
      profileId: uuidv7(),
      title: 'Profile note',
      body: 'Synthetic profile content',
    });
    await em.flush();
    const sentBefore = t.app.outbox.length;
    const actor = {
      kind: 'member',
      id: MINIMAL.member.id,
      accountIds: [MINIMAL.account.id],
    } as const;
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${MINIMAL.account.id}/parts/note/${note.id}/offers`,
      headers: { ...actAs(actor), 'accept-language': 'es' },
      payload: {
        email: 'synthetic@example.test',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'part_not_movable',
      message: 'Una nota escrita por un perfil no se puede mover a otra cuenta.',
    });
    expect(t.app.outbox).toHaveLength(sentBefore);
    expect(await em.execute('select id from part_offers where part_id = ?', [note.id])).toEqual([]);
  });

  it('refuses a member note with a profile image rather than carrying its profile data across accounts', async () => {
    const em = t.app.orm.em.fork();
    const imageId = uuidv7();
    await em.execute(
      `insert into uploads (id, account_id, profile_id, kind, status, type, created_at, delete_after)
       values (?, ?, ?, 'note_image', 'ready', 'image/png', now(), now() + interval '1 day')`,
      [imageId, MINIMAL.account.id, uuidv7()],
    );
    const note = em.create(NoteEntity, {
      accountId: MINIMAL.account.id,
      imageId,
      title: 'Profile image',
      body: 'Synthetic content',
    });
    await em.flush();
    const ctx = t.app.ctx({
      actor: { kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] },
    });
    await expect(
      offerPart(
        ctx,
        MINIMAL.account.id,
        { type: 'note', id: note.id },
        {
          email: 'synthetic@example.test',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        },
      ),
    ).rejects.toMatchObject({ code: 'part_not_movable', messageKey: 'notes.errors.profileImage' });
  });

  it.each([
    {
      step: 'offer',
      locale: 'en',
      message: 'Another note uses this image, so the note cannot move to another account.',
    },
    {
      step: 'accept',
      locale: 'es',
      message: 'Otra nota usa esta imagen, así que la nota no se puede mover a otra cuenta.',
    },
  ])(
    'refuses a shared image at $step, preserving both notes, the upload, rights and the offer',
    async ({ step, locale, message }) => {
      const em = t.app.orm.em.fork();
      const [imageId, toAccountId, recipient, manager] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
      const accountId = MINIMAL.account.id;
      await em.execute(
        `insert into uploads (id, account_id, kind, status, type, created_at, delete_after)
         values (?, ?, 'note_image', 'ready', 'image/png', now(), now() + interval '1 day')`,
        [imageId, accountId],
      );
      em.create(Account, { id: toAccountId, displayId: `A-${toAccountId}`, kind: 'default' });
      for (const id of [recipient, manager])
        em.create(User, {
          id,
          name: 'Synthetic Person',
          email: `${id}@example.test`,
          emailVerified: true,
        });
      em.create(AccountMember, { accountId: toAccountId, userId: recipient, role: 'owner' });
      const note = em.create(NoteEntity, { accountId, imageId, title: 'Offered', body: 'Content' });
      const other = em.create(NoteEntity, {
        accountId,
        imageId: step === 'offer' ? imageId : null,
        title: 'Stays here',
        body: 'Other content',
      });
      const part = { type: 'note', id: note.id };
      em.create(AccountMember, {
        accountId,
        userId: manager,
        role: '',
        rights: [{ gives: 'notes.delete_note', part }],
      });
      await em.flush();
      const actor = { kind: 'member', id: MINIMAL.member.id, accountIds: [accountId] } as const;
      const newActor = { kind: 'member', id: recipient, accountIds: [toAccountId] } as const;
      let token = '';
      if (step === 'accept') {
        await offerPart(t.app.ctx({ actor }), accountId, part, {
          email: `${recipient}@example.test`,
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        });
        token = t.app.outbox.at(-1)?.text.match(/\b[a-f0-9]{64}\b/)?.[0] ?? '';
        expect(token).toHaveLength(64);
        other.imageId = imageId;
        await em.flush();
      }
      const sentBefore = t.app.outbox.length;
      const res = await t.server.inject({
        method: 'POST',
        url:
          step === 'offer'
            ? `/v1/accounts/${accountId}/parts/note/${note.id}/offers`
            : '/v1/part-offers/accept',
        headers: { ...actAs(step === 'offer' ? actor : newActor), 'accept-language': locale },
        payload:
          step === 'offer'
            ? {
                email: `${recipient}@example.test`,
                expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
              }
            : { token, toAccountId },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({
        code: 'part_not_movable',
        message,
      });
      expect(t.app.outbox).toHaveLength(sentBefore);
      const fresh = t.app.orm.em.fork();
      for (const id of [note.id, other.id])
        expect(await fresh.findOneOrFail(NoteEntity, { id })).toMatchObject({ accountId, imageId });
      const image = await t.server.inject({ url: `/v1/uploads/${imageId}`, headers: actAs(actor) });
      expect(image.statusCode).toBe(200);
      expect(image.json()).toMatchObject({ accountId });
      expect(
        (await t.server.inject({ url: `/v1/uploads/${imageId}`, headers: actAs(newActor) }))
          .statusCode,
      ).toBe(404);
      expect(
        await fresh.findOneOrFail(AccountMember, { accountId, userId: manager }),
      ).toMatchObject({
        rights: [{ gives: 'notes.delete_note', part }],
      });
      const offers = await fresh.execute('select accepted_at from part_offers where part_id = ?', [
        note.id,
      ]);
      expect(offers).toEqual(step === 'offer' ? [] : [{ accepted_at: null }]);
      if (step === 'accept') {
        other.imageId = null;
        await em.flush();
        await acceptPart(t.app.ctx({ actor: newActor }), token, toAccountId);
        expect(await t.app.orm.em.fork().findOneOrFail(NoteEntity, { id: note.id })).toMatchObject({
          accountId: toAccountId,
        });
      }
    },
  );
});
