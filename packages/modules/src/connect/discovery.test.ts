import { ok, route } from '@buffcore/contracts';
import { describeProduct, listReachable } from '@buffcore/contracts/connect';
import { uuidv7 } from '@buffcore/db';
import { defineExtension, defineModule, handle, runAction } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { aiModule } from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import { actionTools, proposeAction } from '../automation/action-tools.ts';
import { Consent, consentModule } from '../consent/index.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account, AccountMember, User } from '../identity/entities.ts';
import { identityModule } from '../identity/manifest.ts';
import { notificationsModule } from '../notifications/manifest.ts';
import { pushModule } from '../push/manifest.ts';
import { discoveryChannels } from './discovery.ts';
import { connectModule } from './manifest.ts';

const accountId = uuidv7();
const userId = uuidv7();
const otherId = uuidv7();
const foreignAccount = uuidv7();
const owner = actAs({ kind: 'operator', id: uuidv7(), roles: ['owner'] });
const machine = actAs({ kind: 'client', id: uuidv7(), roles: ['owner'], via: 'api-key' });
const params = { accountId, userId };
const url = `/v1/admin/accounts/${accountId}/people/${userId}/channels`;

const send = route({
  method: 'POST',
  path: '/v1/ext/courier/send',
  name: 'send',
  carries: [],
  response: ok,
  mcp: true,
  action: { risk: 'high' },
  description: 'Send a message using the synthetic courier, subject to the caller action rules.',
});
const courier = defineExtension({
  key: 'courier',
  description: 'A synthetic sending extension.',
  offers: ['courier.send'],
  routes: [handle(send, async () => ({ ok: true as const }))],
  contributes: [
    discoveryChannels.add({
      'courier.message': { module: 'courier', consent: 'courier_updates', action: 'courier.send' },
    }),
  ],
});
const mappings = defineModule({
  key: 'example',
  description: 'The product maps channels to consent kinds explicitly.',
  purposes: [{ key: 'example.helper', class: 'internal', kind: 'agent' }],
  routes: [
    handle(
      route({
        method: 'GET',
        path: '/v1/example/private',
        name: 'private_read',
        response: ok,
        mcp: true,
        carries: ['contact'],
        description:
          'A synthetic offered read carrying contact data to test the purpose class boundary.',
      }),
      async () => ({ ok: true as const }),
    ),
  ],
  contributes: [
    discoveryChannels.add({
      email: { module: 'notifications', consent: 'weekly_email' },
      push: { module: 'push', consent: 'reminders' },
    }),
  ],
});
const kinds = Object.fromEntries(
  ['weekly_email', 'reminders', 'courier_updates'].map((key) => [
    key,
    {
      about: 'account' as const,
      label: `example.${key}`,
      text: key,
      methods: ['test'],
    },
  ]),
);

describe('discovery through the shared read doors', () => {
  let t: TestApp;
  let bare: TestApp;

  const read = (headers = machine, path = url) => t.server.inject({ url: path, headers });
  const consent = (kind: string, overrides: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    accountId,
    profileId: null,
    kind,
    method: 'test',
    reference: 'private@example.test +15555550123',
    textVersionId: uuidv7(),
    textVersionNo: 1,
    textLocale: 'en',
    givenBy: userId,
    ...overrides,
  });

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({ roles: ['support'] }),
        audit,
        notificationsModule(),
        pushModule(),
        consentModule({ kinds, methods: {} }),
        connectModule(),
        courier,
        mappings,
        aiModule({ classes: { internal: { providers: [] } }, profiles: {} }),
      ],
      product: {
        features: ['consent', 'push', 'mcp-server', 'ai'],
        extensions: { courier: { package: '@test/courier' } },
      },
    });
    bare = await createTestApp({ modules: [identityModule(), connectModule()] });
    for (const app of [t, bare]) {
      const em = app.app.orm.em.fork();
      em.create(Account, { id: accountId, displayId: 'H-AO3', kind: 'household' });
      for (const id of [userId, otherId]) {
        em.create(User, {
          id,
          name: 'Synthetic Person',
          email: `${id}@example.test`,
          emailVerified: true,
        });
        em.create(AccountMember, { accountId, userId: id, role: 'owner' });
      }
      await em.flush();
    }
  });
  afterAll(async () => {
    for (const app of [t, bare]) {
      if (!app) continue;
      await closeAuth(app.app);
      await app.close();
    }
  });
  beforeEach(async () => {
    await t.app.orm.em.fork().nativeDelete(Consent, {});
  });

  it('offers discovery to people, machines and agents and sends only capability metadata', async () => {
    for (const headers of [owner, machine]) {
      const res = await t.server.inject({ url: describeProduct.path, headers });
      expect(res.statusCode).toBe(200);
      expect(res.json().packages.map((p: { key: string }) => p.key)).toContain('courier');
      expect(res.json().channels.map((c: { key: string }) => c.key)).toEqual([
        'email',
        'push',
        'courier.message',
      ]);
      expect(res.body).not.toMatch(/private@example|\+15555550123|Synthetic Person/);
    }
    expect((await t.server.inject({ url: describeProduct.path })).statusCode).toBe(401);
    const ctx = t.app.ctx();
    const tools = actionTools(ctx, {
      purpose: 'example.helper',
      actions: ['connect.describe_product'],
    });
    expect(tools.connect_describe_product?.description).toBe(describeProduct.description);
    // An agent has no roles, and a read has no rule: the Owner-only read is never its tool.
    expect(listReachable.roles?.length).toBeGreaterThan(0);
    expect(() =>
      actionTools(ctx, { purpose: 'example.helper', actions: ['connect.list_reachable'] }),
    ).toThrow(/behind roles/);
    await expect(
      proposeAction(ctx, {
        purpose: 'example.helper',
        action: 'connect.list_reachable',
        input: { params },
      }),
    ).rejects.toThrow(/behind roles/);
    expect(() =>
      actionTools(ctx, {
        purpose: 'example.helper',
        actions: ['example.private_read'],
      }),
    ).toThrow(/may not receive/);
    expect(tools.connect_describe_product?.input.safeParse({}).success).toBe(true);
    expect(await tools.connect_describe_product?.run({})).toMatchObject({
      done: { packages: expect.any(Array) },
    });
  });

  it('follows a person granting and then withdrawing channel consent without returning evidence', async () => {
    expect((await read()).json()).toEqual({ channels: [] });
    const em = t.app.orm.em.fork();
    const row = em.create(Consent, consent('weekly_email'));
    em.create(Consent, consent('reminders'));
    em.create(Consent, consent('courier_updates'));
    await em.flush();
    for (const headers of [owner, machine]) {
      const res = await read(headers);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ channels: ['email', 'push', 'courier.message'] });
      expect(res.body).not.toMatch(/@|\+15555550123|reference|givenBy|textVersion/);
    }
    const withdrawal = await t.server.inject({
      method: 'POST',
      url: `/v1/consents/${row.id}/withdraw`,
      headers: actAs({ kind: 'member', id: userId, accountIds: [accountId] }),
    });
    expect(withdrawal.statusCode).toBe(200);
    expect((await read()).json()).toEqual({ channels: ['push', 'courier.message'] });
    expect(
      await runAction(
        t.app.ctx({ actor: { kind: 'client', id: uuidv7(), roles: ['owner'] } }),
        listReachable,
        { params },
      ),
    ).toEqual({ channels: ['push', 'courier.message'] });
    expect(await t.app.orm.em.fork().count(Consent, {})).toBe(3);
    const audits = await t.app.orm.em
      .fork()
      .execute<{ action: string }[]>(
        "select action from audit_log where action = 'connect.list_reachable'",
      );
    expect(audits.length).toBeGreaterThan(0);
  });

  it('refuses a machine without the People role, along with other members and anonymous callers', async () => {
    for (const actor of [
      { kind: 'client', id: uuidv7(), roles: ['support'], via: 'api-key' as const },
      { kind: 'operator', id: uuidv7(), roles: ['support'], via: 'mcp' as const },
      { kind: 'member', id: userId, accountIds: [accountId] },
    ]) {
      expect((await read(actAs(actor))).statusCode).toBe(403);
      await expect(
        runAction(t.app.ctx({ actor }), listReachable, { params }),
      ).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect((await read({})).statusCode).toBe(401);
    expect((await read(machine, url.replace(userId, 'not-an-id'))).statusCode).toBe(400);
    expect((await read(machine, url.replace(userId, uuidv7()))).statusCode).toBe(404);
    expect((await read(machine, url.replace(accountId, foreignAccount))).statusCode).toBe(404);
  });

  it('never treats another member, account, profile, removed kind or withdrawn record as consent', async () => {
    const em = t.app.orm.em.fork();
    em.create(Consent, consent('weekly_email', { givenBy: otherId }));
    em.create(Consent, consent('reminders', { accountId: foreignAccount }));
    em.create(Consent, consent('courier_updates', { profileId: uuidv7() }));
    em.create(Consent, consent('removed_kind'));
    em.create(Consent, consent('reminders', { withdrawnAt: new Date(), withdrawnBy: userId }));
    await em.flush();
    expect((await read()).json()).toEqual({ channels: [] });
    await em.nativeUpdate(Account, { id: accountId }, { deletedAt: new Date() });
    expect((await read()).statusCode).toBe(404);
    await em.nativeUpdate(Account, { id: accountId }, { deletedAt: null });
  });

  it('reads all consent pages, including a live record behind more than a hundred withdrawn ones', async () => {
    const em = t.app.orm.em.fork();
    em.create(Consent, consent('weekly_email'));
    for (let i = 0; i < 102; i++) {
      em.create(Consent, consent('reminders', { withdrawnAt: new Date(), withdrawnBy: userId }));
    }
    await em.flush();
    expect((await read()).json()).toEqual({ channels: ['email'] });
  });

  it('works without consent, notifications or push and never offers consent writes', async () => {
    const res = await bare.server.inject({ url, headers: machine });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ channels: [] });
    const inventory = await bare.server.inject({ url: describeProduct.path, headers: machine });
    expect(inventory.json().channels).toEqual([]);
    for (const [method, path, payload] of [
      [
        'POST',
        `/v1/accounts/${accountId}/consents`,
        { kind: 'weekly_email', method: 'test', text: { locale: 'en', versionNo: 1 } },
      ],
      ['POST', `/v1/consents/${uuidv7()}/withdraw`, undefined],
    ] as const) {
      const result = await t.server.inject({ method, url: path, headers: machine, payload });
      expect(result.statusCode).toBe(403);
    }
  });
});
