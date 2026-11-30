import { uuidv7 } from '@buffcore/db';
import { type Actor, runAction } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { AccountInvite } from './account-invite-entity.ts';
import { closeAuth } from './auth.ts';
import { AccountMember } from './entities.ts';
import { identityModule } from './manifest.ts';
import { PartOffer } from './part-offer-entity.ts';
import { acceptPart, listPartOffers, offerPart, revokePartOffer } from './part-offers.ts';
import { holdsRight } from './rights.ts';
import {
  type MoveFixture,
  MovePart,
  MoveRow,
  moveFixture,
  moveModule,
  moving,
} from './test/move-fixture.ts';

describe('moving a part: ownership and the one-time token', () => {
  let t: TestApp;
  let f: MoveFixture;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({
          accountRoles: {
            viewer: ['identity.list_rights'],
            builder: ['projects.start_change'],
            manager: ['identity.offer_part', 'identity.revoke_part_offer'],
          },
        }),
        audit,
        moveModule,
      ],
    });
  });
  beforeEach(async () => {
    f = await moveFixture(t);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  const offer = async () => offerPart(await f.ctx(), f.accountId, f.part, f.offerInput());
  const accept = async (token = f.offerToken(), id = f.guest, accountId = f.homeId) =>
    acceptPart(await f.ctx(id), token, accountId);

  it('only allows an actual Owner to offer, even if a manager holds the action on the part', async () => {
    expect(await holdsRight(await f.ctx(f.manager), 'identity.offer_part', f.part)).toBe(true);
    await f.rights(f.viewer, 'viewer', [{ gives: 'identity.set_rights' }]);
    expect(await holdsRight(await f.ctx(f.viewer), 'identity.set_rights', f.part)).toBe(true);
    const outsider = await f.actor(f.stranger, { kind: 'operator', roles: ['owner'] });
    for (const actor of [
      await f.actor(f.manager),
      await f.actor(f.viewer),
      await f.actor(f.guest),
      await f.actor(f.stranger),
      outsider,
    ]) {
      await expect(
        offerPart(t.app.ctx({ actor }), f.accountId, f.part, f.offerInput()),
      ).rejects.toMatchObject({ code: 'forbidden' });
      expect(
        (
          await t.server.inject({
            method: 'POST',
            url: `/v1/accounts/${f.accountId}${f.offerPath}`,
            payload: f.offerInput(),
            headers: actAs(actor),
          })
        ).statusCode,
      ).toBe(403);
    }
    const response = await f.call('POST', f.offerPath, f.offerInput());
    expect(response.statusCode).toBe(200);
    const row = await t.app.orm.em.fork().findOneOrFail(PartOffer, { id: response.json().id });
    expect(row.offerTokenHash).not.toBe(f.offerToken());
    expect(JSON.stringify(response.json())).not.toMatch(/offerTokenHash|[a-f0-9]{64}/);
    expect(t.app.outbox.at(-1)?.subject).toBe('Una oferta para mover una parte en test');
  });

  it('refuses immovable, foreign and missing parts, duplicate offers and invalid expiry', async () => {
    await expect(
      offerPart(await f.ctx(), f.accountId, { ...f.part, type: 'fixed' }, f.offerInput()),
    ).rejects.toMatchObject({ code: 'part_not_movable', status: 409 });
    for (const part of [
      f.elsewhere,
      { type: 'project', id: uuidv7() },
      { ...f.part, type: 'account' },
    ])
      await expect(
        offerPart(await f.ctx(), f.accountId, part, f.offerInput()),
      ).rejects.toMatchObject({ code: 'validation_failed' });
    for (const expiresAt of [
      new Date(0).toISOString(),
      new Date(Date.now() + 31 * 86_400_000).toISOString(),
    ])
      await expect(
        offerPart(await f.ctx(), f.accountId, f.part, f.offerInput({ expiresAt })),
      ).rejects.toMatchObject({ code: 'validation_failed' });
    const sent = await offer();
    await expect(offer()).rejects.toMatchObject({ code: 'part_offer_open' });
    await revokePartOffer(await f.ctx(), f.accountId, sent.id);
    await expect(offer()).resolves.toMatchObject({ accountId: f.accountId });
  });

  it('refuses the wrong email and a recipient without actual destination ownership', async () => {
    await offer();
    await expect(accept(f.offerToken(), f.stranger)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(accept(f.offerToken(), f.guest, f.otherId)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await f.rights(f.guest, 'viewer', [{ gives: 'owner' }]);
    await expect(accept(f.offerToken(), f.guest, f.accountId)).rejects.toMatchObject({
      code: 'part_same_account',
    });
    await t.app.orm.em
      .fork()
      .nativeUpdate(
        AccountMember,
        { accountId: f.homeId, userId: f.guest },
        { role: 'viewer', rights: [{ gives: 'owner' }] },
      );
    await expect(accept()).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('accepts for the signed-in recipient with a viewer account selected', async () => {
    await f.rights(f.guest, 'viewer', []);
    await offer();
    const headers = actAs(await f.actor(f.guest));
    const redeem = (accountId: string, toAccountId = f.homeId) =>
      t.server.inject({
        method: 'POST',
        url: '/v1/part-offers/accept',
        payload: { token: f.offerToken(), toAccountId },
        headers: { ...headers, 'x-account-id': accountId },
      });
    const invalid = await redeem('invalid');
    expect(invalid.statusCode).toBe(403);
    expect(invalid.json()).toMatchObject({ code: 'forbidden' });
    const unowned = await redeem(f.accountId, f.otherId);
    expect(unowned.statusCode).toBe(403);
    expect(unowned.json()).toMatchObject({ code: 'forbidden' });
    const accepted = await redeem(f.accountId);
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(await t.app.orm.em.fork().findOneOrFail(MovePart, { id: f.part.id })).toMatchObject({
      accountId: f.homeId,
    });
  });

  it('rejects expired, revoked, malformed, unknown and consumed tokens', async () => {
    const sent = await offer();
    const token = f.offerToken();
    await t.app.orm.em.fork().nativeUpdate(PartOffer, { id: sent.id }, { expiresAt: new Date(0) });
    await expect(accept(token)).rejects.toMatchObject({ code: 'part_offer_invalid' });
    const next = await offer();
    const revoked = f.offerToken();
    await revokePartOffer(await f.ctx(), f.accountId, next.id);
    for (const bad of [revoked, 'bad', '0'.repeat(64)])
      await expect(accept(bad)).rejects.toMatchObject({ code: 'part_offer_invalid' });
    await offer();
    const used = f.offerToken();
    await accept(used);
    await expect(accept(used)).rejects.toMatchObject({ code: 'part_offer_invalid' });
  });

  it('rechecks the offering Owner and current part account before acceptance', async () => {
    await offer();
    await f.rights(f.owner, 'viewer', []);
    await expect(accept()).rejects.toMatchObject({ code: 'part_offer_invalid' });
    await f.rights(f.owner, 'owner', []);
    await t.app.orm.em.fork().nativeUpdate(MovePart, { id: f.part.id }, { accountId: f.otherId });
    await expect(accept()).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('only allows a source Owner to revoke, and cannot revoke an accepted offer', async () => {
    const sent = await offer();
    for (const id of [f.manager, f.viewer, f.guest])
      await expect(revokePartOffer(await f.ctx(id), f.accountId, sent.id)).rejects.toMatchObject({
        code: 'forbidden',
      });
    await expect(revokePartOffer(await f.ctx(), f.accountId, uuidv7())).rejects.toMatchObject({
      code: 'not_found',
    });
    await accept();
    await expect(revokePartOffer(await f.ctx(), f.accountId, sent.id)).rejects.toMatchObject({
      code: 'part_offer_invalid',
    });
  });

  it('moves every row, clears old rights and invites, gives the new Owner access and audits both accounts', async () => {
    await f.rights(f.manager, '', [
      { gives: 'builder', part: f.part },
      { gives: 'builder', part: f.otherPart },
    ]);
    const em = t.app.orm.em.fork();
    em.create(AccountInvite, {
      accountId: f.accountId,
      invitedBy: f.owner,
      inviteEmail: f.email(f.stranger),
      scope: { part: f.part, rights: ['builder'] },
      inviteTokenHash: 'a'.repeat(64),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await em.flush();
    await offer();
    const result = await t.server.inject({
      method: 'POST',
      url: '/v1/part-offers/accept',
      payload: { token: f.offerToken(), toAccountId: f.homeId },
      headers: actAs(await f.actor(f.guest)),
    });
    expect(result.json()).toEqual({ ok: true });
    expect(await t.app.orm.em.fork().findOneOrFail(MovePart, { id: f.part.id })).toMatchObject({
      accountId: f.homeId,
    });
    expect(await t.app.orm.em.fork().findOneOrFail(MoveRow, { partId: f.part.id })).toMatchObject({
      accountId: f.homeId,
    });
    for (const id of [f.owner, f.manager, f.viewer])
      expect(await holdsRight(await f.ctx(id), 'projects.start_change', f.part)).toBe(false);
    expect(await holdsRight(await f.ctx(f.guest), 'projects.start_change', f.part)).toBe(true);
    expect(await f.membership(f.manager)).toMatchObject({
      rights: [{ gives: 'builder', part: f.otherPart }],
    });
    expect(
      await t.app.orm.em.fork().findOneOrFail(AccountInvite, { accountId: f.accountId }),
    ).toMatchObject({ revokedAt: expect.any(Date) });
    const rows = await t.app.orm.em.fork().find(AuditLog, {
      action: 'identity.accept_part',
      objectId: { $in: [f.accountId, f.homeId] },
    });
    expect(rows).toHaveLength(2);
    for (const row of rows)
      expect(row).toMatchObject({
        actorId: f.guest,
        detail: { part: f.part, fromAccountId: f.accountId, toAccountId: f.homeId },
      });
    expect(moving.changes).toEqual([
      { ...f.part, fromAccountId: f.accountId, toAccountId: f.homeId },
    ]);
    expect(JSON.stringify([rows, moving.changes])).not.toMatch(/@example|TokenHash|[a-f0-9]{64}/);
  });

  it.each(['fail', 'failAfter'] as const)(
    'rolls back parts, dependent rows, rights and token if %s throws',
    async (failure) => {
      await offer();
      moving[failure] = true;
      await expect(accept()).rejects.toThrow(
        failure === 'fail' ? 'dependent move failed' : 'notification failed',
      );
      const em = t.app.orm.em.fork();
      expect(await em.findOneOrFail(MovePart, { id: f.part.id })).toMatchObject({
        accountId: f.accountId,
      });
      expect(await em.findOneOrFail(MoveRow, { partId: f.part.id })).toMatchObject({
        accountId: f.accountId,
      });
      expect(await f.membership(f.manager)).toMatchObject({
        rights: expect.arrayContaining([{ gives: 'builder', part: f.part }]),
      });
      expect(await em.findOneOrFail(PartOffer, { partId: f.part.id })).toMatchObject({
        acceptedAt: null,
        toAccountId: null,
      });
      expect(
        await em.count(AuditLog, { action: 'identity.accept_part', objectId: f.accountId }),
      ).toBe(0);
      moving[failure] = false;
      await expect(accept()).resolves.toBeUndefined();
    },
  );

  it('serializes concurrent offers and concurrent acceptance', async () => {
    const offers = await Promise.allSettled([offer(), offer()]);
    expect(offers.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const accepts = await Promise.allSettled([accept(), accept()]);
    expect(accepts.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(moving.changes).toHaveLength(1);
  });

  it('is callable through runAction and closes every write function and route to machine doors', async () => {
    await runAction(await f.ctx(), 'identity.offer_part', {
      params: { accountId: f.accountId, ...f.part, type: f.part.type, id: f.part.id },
      body: f.offerInput(),
    });
    for (const actor of [
      await f.actor(f.owner, { via: 'mcp' }),
      await f.actor(f.owner, { preview: {} }),
      { kind: 'system', id: 'system' },
      { kind: 'agent', id: 'test' },
      { kind: 'client', id: uuidv7(), roles: ['owner'] },
    ] as Actor[]) {
      const ctx = t.app.ctx({ actor });
      await expect(offerPart(ctx, f.accountId, f.part, f.offerInput())).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(revokePartOffer(ctx, f.accountId, uuidv7())).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(acceptPart(ctx, f.offerToken(), f.homeId)).rejects.toMatchObject({
        code: 'forbidden',
      });
      for (const [url, payload] of [
        [`/v1/accounts/${f.accountId}${f.offerPath}`, f.offerInput()],
        [`/v1/accounts/${f.accountId}/part-offers/${uuidv7()}/revoke`, {}],
        ['/v1/part-offers/accept', { token: f.offerToken(), toAccountId: f.homeId }],
      ] as const)
        expect(
          (await t.server.inject({ method: 'POST', url, payload, headers: actAs(actor) }))
            .statusCode,
        ).toBe(403);
    }
    await expect(
      offerPart(t.app.ctx({ actor: null }), f.accountId, f.part, f.offerInput()),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(
      (
        await t.server.inject({
          method: 'POST',
          url: `/v1/accounts/${f.accountId}${f.offerPath}`,
          payload: f.offerInput(),
        })
      ).statusCode,
    ).toBe(401);
  });

  it('lists pending offers without contacts or credentials, with pagination and live account rights', async () => {
    const sent = await offer();
    await offerPart(await f.ctx(), f.accountId, f.otherPart, f.offerInput());
    const first = (await f.call('GET', '/part-offers?limit=1')).json();
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBe(first.items[0].id);
    const next = (await f.call('GET', `/part-offers?limit=1&cursor=${first.nextCursor}`)).json();
    expect(next.items).toHaveLength(1);
    expect(next.nextCursor).toBeNull();
    expect(JSON.stringify(first)).not.toMatch(/@example|offerTokenHash|[a-f0-9]{64}/);
    await expect(listPartOffers(await f.ctx(f.guest), f.accountId)).rejects.toMatchObject({
      code: 'forbidden',
    });
    const mcp = await f.actor(f.owner, { kind: 'operator', roles: ['owner'], via: 'mcp' });
    expect(
      (
        await t.server.inject({
          url: `/v1/accounts/${f.accountId}/part-offers`,
          headers: actAs(mcp),
        })
      ).json().items,
    ).toHaveLength(2);
    await revokePartOffer(await f.ctx(), f.accountId, sent.id);
    expect(await listPartOffers(await f.ctx(), f.accountId)).toHaveLength(1);
  });
});
