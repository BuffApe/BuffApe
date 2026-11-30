// Rules for kinds a package adds (W20, AUTOMATION.md): a kind reads as a machine unless its package
// says it is a person. A machine key's call to an action waits for a person unless a rule lets
// machines run it, an always-human one always waits for an Owner, its writes are audited, and
// approving it checks its key still works. A profile (a person at a device) is read as a person,
// as before; a call it asked for is the profile's, so it goes with the profile, and a machine's
// only with its account. Made-up IDs only.
import { randomUUID } from 'node:crypto';
import { defineProduct } from '@buffcore/config';
import { ok, route } from '@buffcore/contracts';
import { type Actor, defineModule, handle } from '@buffcore/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createMachineKey, MACHINE_KEY_HEADER, revokeMachineKey } from '../connect/index.ts';
import { Device } from '../devices/entities.ts';
import { InboxItem } from '../inbox/entities.ts';
import { buffcoreModules } from '../index.ts';
import { onDeleteAccount, onDeleteSubject } from '../privacy/index.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { actAs, createProductTestApp, MINIMAL, member, owner, type TestApp } from '../testing.ts';
import { defaultRules } from './store.ts';

const ACCOUNT = MINIMAL.account.id;
const { first } = PROFILES;
const part = { type: 'account', id: ACCOUNT };
const ran: string[] = [];

/** Actions a machine and a profile may call; sealing is always a person's. */
const stamp = route({
  method: 'POST',
  path: '/v1/test/stamp',
  response: ok,
  actors: ['machine', 'profile'],
  name: 'stamp',
  action: { risk: 'low' },
});
const seal = route({
  method: 'POST',
  path: '/v1/test/seal',
  response: ok,
  actors: ['machine', 'profile'],
  name: 'seal',
  action: { risk: 'low', alwaysHuman: true },
});
const desk = defineModule({
  key: 'desk',
  description: 'Actions a machine and a profile may call, for testing rules.',
  routes: [
    handle(stamp, async (_req, ctx) => {
      ran.push(`stamp as ${ctx.actor?.kind}`);
      return { ok: true as const };
    }),
    handle(seal, async (_req, ctx) => {
      ran.push(`seal as ${ctx.actor?.kind}`);
      return { ok: true as const };
    }),
  ],
  // A package's default that lets machines run its action: never an always-human one.
  contributes: [defaultRules.add({ action: 'desk.seal', who: ['machines'], do: 'run' })],
  catalog: { en: { 'desk.actions.stamp': 'Stamp', 'desk.actions.seal': 'Seal' }, es: {} },
});

const product = defineProduct({
  name: 'test',
  buffcore: '0.7.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['profiles', 'devices', 'ai', 'automation', 'machine-keys'],
});

describe('rules for kinds a package adds', () => {
  let t: TestApp;
  /** The profile on a device of the seeded account: a person at the device. */
  let profile: Actor;
  let deviceId: string;

  const post = (url: string, headers: Record<string, string>, payload: object = {}) =>
    t.server.inject({ method: 'POST', url, headers, payload });
  const machineKey = async () =>
    createMachineKey(t.app.ctx({ actor: member }), { part, name: 'Till', expiresInDays: 30 });
  const asMachine = (secret: string) => ({ [MACHINE_KEY_HEADER]: secret });
  const setRules = (action: string, rules: object[] | null) =>
    t.server.inject({
      method: 'PUT',
      url: `/v1/admin/rules/${action}`,
      headers: actAs(owner),
      payload: { rules },
    });
  const approve = (itemId: string) => post(`/v1/admin/approvals/${itemId}/approve`, actAs(owner));
  const item = (id: string) => t.app.orm.em.fork().findOne(InboxItem, { id });
  const audits = (action: string, kind: string) =>
    t.app.orm.em
      .fork()
      .execute<{ actor_id: string; result: string; detail: Record<string, unknown> | null }[]>(
        'select actor_id, result, detail from audit_log where action = ? and actor_kind = ? order by at, id',
        [action, kind],
      );

  beforeAll(async () => {
    t = await createProductTestApp({
      modules: [
        ...buffcoreModules(product, {
          profiles: { displayPrefix: 'T', settings: z.object({}).passthrough() },
          devices: {
            pairing: { digits: 6, minutes: 10 },
            gate: { digits: 4, tries: 3, waitSeconds: 30 },
          },
          ai: { classes: { internal: { providers: ['anthropic'] } }, profiles: {} },
          automation: {
            classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
          },
        }),
        desk,
      ],
      product,
    });
    const em = t.app.orm.em.fork();
    const device = em.create(Device, {
      accountId: ACCOUNT,
      name: 'Kitchen tablet',
      profileIds: [first.id],
      secretHash: randomUUID(),
      createdBy: MINIMAL.member.id,
    });
    await em.flush();
    deviceId = device.id;
    profile = {
      kind: 'profile',
      id: first.id,
      accountId: ACCOUNT,
      locale: 'en',
      claims: { deviceId, accountId: ACCOUNT },
    };
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    ran.length = 0;
    await setRules('desk.stamp', null);
  });

  it('holds a machine’s call to an action for a person, and runs it where a rule lets machines; both audited', async () => {
    const { key, secret } = await machineKey();
    const held = await post('/v1/test/stamp', asMachine(secret));
    expect(held.statusCode).toBe(202);
    expect(ran).toEqual([]);
    const { itemId } = held.json().waiting;
    // The call is the account's, never a profile's: the key's ID is no profile.
    expect(await item(itemId)).toMatchObject({ accountId: ACCOUNT, profileId: null });

    expect((await setRules('desk.stamp', [{ who: ['machines'], do: 'run' }])).statusCode).toBe(200);
    expect((await post('/v1/test/stamp', asMachine(secret))).statusCode).toBe(200);
    expect(ran).toEqual(['stamp as machine']);
    expect(await audits('desk.stamp', 'machine')).toEqual([
      { actor_id: key.id, result: 'ok', detail: { waiting: itemId } },
      { actor_id: key.id, result: 'ok', detail: null },
    ]);
  });

  it('never runs an always-human action for a machine, whatever its rules say: it waits for an Owner', async () => {
    const { key, secret } = await machineKey();
    const held = await post('/v1/test/seal', asMachine(secret));
    expect(held.statusCode).toBe(202);
    expect(ran).toEqual([]);
    const { itemId } = held.json().waiting;
    expect((await item(itemId))?.detail).toMatchObject({ approvers: ['owner'], edit: false });
    // An Owner approves: it runs once, as the machine, the approver beside it.
    expect((await approve(itemId)).json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual(['seal as machine']);
    expect((await audits('desk.seal', 'machine')).at(-1)).toEqual({
      actor_id: key.id,
      result: 'ok',
      detail: { approval: itemId, approvedBy: owner.id },
    });
  });

  it('refuses to run a held machine call once its key is revoked, and keeps it open (BC-D23)', async () => {
    const { key, secret } = await machineKey();
    const { itemId } = (await post('/v1/test/stamp', asMachine(secret))).json().waiting;
    await revokeMachineKey(t.app.ctx({ actor: member }), part, key.id);
    const gone = await approve(itemId);
    expect(gone.statusCode).toBe(409);
    expect(gone.json().code).toBe('requester_gone');
    expect(ran).toEqual([]);
    expect((await item(itemId))?.status).toBe('open');
  });

  it('reads a profile’s call as a person’s, as before: it runs, unaudited, unless a rule holds it', async () => {
    expect((await post('/v1/test/stamp', actAs(profile))).statusCode).toBe(200);
    expect((await post('/v1/test/seal', actAs(profile))).statusCode).toBe(200);
    expect(ran).toEqual(['stamp as profile', 'seal as profile']);
    expect(await audits('desk.stamp', 'profile')).toEqual([]);

    await setRules('desk.stamp', [{ who: ['people'], do: 'approve' }]);
    const { itemId } = (await post('/v1/test/stamp', actAs(profile))).json().waiting;
    expect(await item(itemId)).toMatchObject({ accountId: ACCOUNT, profileId: first.id });
    expect((await approve(itemId)).json()).toEqual({ resolution: 'approved' });
    expect(ran.at(-1)).toBe('stamp as profile');

    // Taken off the device before anyone approves: it can't run as the profile.
    const later = (await post('/v1/test/stamp', actAs(profile))).json().waiting.itemId;
    const devices = () => t.app.orm.em.fork();
    await devices().nativeUpdate(Device, { id: deviceId }, { profileIds: [] });
    expect((await approve(later)).json().code).toBe('requester_gone');
    await devices().nativeUpdate(Device, { id: deviceId }, { profileIds: [first.id] });
    expect((await approve(later)).json()).toEqual({ resolution: 'approved' });
  });

  it('deletes a profile’s held call with the profile, and a machine’s only with its account', async () => {
    await setRules('desk.stamp', [{ who: ['people'], do: 'approve' }]);
    const { secret } = await machineKey();
    const byProfile = (await post('/v1/test/stamp', actAs(profile))).json().waiting.itemId;
    const byMachine = (await post('/v1/test/stamp', asMachine(secret))).json().waiting.itemId;
    const ctx = t.app.ctx({ actor: null });
    const anonymousId = randomUUID();
    const forgetSubject = onDeleteSubject.answers(t.app).get('inbox');
    await forgetSubject?.(ctx, { type: 'profile', id: first.id, accountId: ACCOUNT, anonymousId });
    expect(await item(byProfile)).toBeNull();
    expect(await item(byMachine)).not.toBeNull();
    const forgetAccount = onDeleteAccount.answers(t.app).get('inbox');
    await forgetAccount?.(ctx, { accountId: ACCOUNT, userIds: [], subjects: {}, anonymousId });
    expect(await item(byMachine)).toBeNull();
  });
});
