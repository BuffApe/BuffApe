// People's safe actions (v0.6): resend the email check, pause and resume a profile, remove a
// device. The Owner runs each in the console (an audited write); a machine's or an agent's call
// waits in AI drafts for a person, saying what it changes. A paused profile's device is refused,
// and no live session starts for it, until it is resumed; nothing is deleted. Made-up people only.
import { defineProduct } from '@buffcore/config';
import { route, zId } from '@buffcore/contracts';
import { DEVICE_HEADER, PROFILE_HEADER } from '@buffcore/contracts/devices';
import { LiveSessionStart } from '@buffcore/contracts/realtime';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { type Actor, defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Device, ProfileGate } from './devices/entities.ts';
import { closeAuth } from './identity/auth.ts';
import { AccountMember, User } from './identity/entities.ts';
import { MINIMAL } from './identity/seeds.ts';
import { buffcoreModules } from './index.ts';
import { Profile } from './profiles/entities.ts';
import { PROFILES } from './profiles/seeds.ts';
import { defineRealtime } from './realtime/config.ts';
import { startSession } from './realtime/sessions.ts';

const ACCOUNT = MINIMAL.account.id;
const { first, second } = PROFILES;
/** Adults on the seeded account who haven't confirmed their address; they read Spanish. */
const RUI = { id: uuidv7(), name: 'Rui Example', email: 'rui.example@example.test' };
const NOA = { id: uuidv7(), name: 'Noa Example', email: 'noa.example@example.test' };
const WAIT = { timeout: 5_000 };

type Headers = Record<string, string>;
const ownerActor: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const owner = actAs(ownerActor);
/** An MCP client acting for the Owner. */
const mcp = actAs({ ...ownerActor, via: 'mcp', credentialId: uuidv7() });
const member = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT] });
const device = (secret: string, profileId?: string): Headers => ({
  [DEVICE_HEADER]: secret,
  ...(profileId ? { [PROFILE_HEADER]: profileId } : {}),
});

/** Routes a device and a member may call: who is acting, and starting a live session. */
const whoami = route({
  method: 'GET',
  path: '/v1/test/whoami',
  response: z.object({ kind: z.string(), id: z.string() }),
  actors: ['device', 'profile'],
  name: 'get_whoami',
});
const startLive = route({
  method: 'POST',
  path: '/v1/test/live',
  body: z.object({ profileId: zId.optional() }),
  response: LiveSessionStart,
  actors: ['device', 'profile'],
  name: 'start_live',
});
const testing = defineModule({
  key: 'testing',
  description: 'Who is acting, and a live session start.',
  routes: [
    handle(whoami, async (_req, ctx) => ({ kind: ctx.actor?.kind ?? '', id: ctx.actor?.id ?? '' })),
    handle(startLive, ({ body }, ctx) => startSession(ctx, { profileId: body.profileId })),
  ],
});

const product = defineProduct({
  name: 'test',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['profiles', 'devices', 'realtime', 'ai', 'automation', 'mcp-server'],
});

describe('People’s safe actions', () => {
  let t: TestApp;
  type Method = 'GET' | 'POST' | 'DELETE';
  const call = (method: Method, url: string, headers: Headers, payload?: object) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const em = () => t.app.orm.em.fork();
  const auditRows = (action: string) =>
    em().execute<{ object_id: string; result: string; actor_id: string; detail: unknown }[]>(
      'select object_id, result, actor_id, detail from audit_log where action = ? order by id',
      [action],
    );
  const pausedAt = async (profileId: string) =>
    (await em().findOneOrFail(Profile, { id: profileId })).pausedAt ?? null;
  /** The member turns a device into profile mode for both profiles: its grant's secret. */
  const grant = async () => {
    const res = await call('POST', `/v1/accounts/${ACCOUNT}/devices`, member, {
      name: 'Kitchen tablet',
      profileIds: [first.id, second.id],
    });
    expect(res.statusCode).toBe(200);
    return res.json() as { secret: string; device: { id: string } };
  };
  const codeMails = (to = RUI.email) =>
    t.app.outbox.filter((m) => m.to === to && m.template === 'emails.signInCode');
  const approve = (itemId: string) =>
    call('POST', `/v1/admin/automation/drafts/${itemId}/approve`, owner, {});
  const draft = (itemId: string, headers = owner) =>
    call('GET', `/v1/admin/automation/drafts/${itemId}`, headers);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        ...buffcoreModules(product, {
          profiles: { displayPrefix: 'T', settings: z.object({}).passthrough() },
          devices: {
            pairing: { digits: 6, minutes: 10 },
            gate: { digits: 4, tries: 3, waitSeconds: 30 },
          },
          realtime: defineRealtime({ path: '/v1/live/ws', messages: [], ticketSeconds: 60 }),
          ai: { classes: { internal: { providers: ['anthropic'] } }, profiles: {} },
          automation: {
            classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
          },
        }),
        testing,
      ],
      product,
    });
    const seeding = em();
    await runSeeds(seeding, 'minimal', t.app.seedSets(), t.app);
    const now = new Date();
    for (const adult of [RUI, NOA]) {
      seeding.create(User, {
        ...adult,
        emailVerified: false,
        locale: 'es',
        createdAt: now,
        updatedAt: now,
      });
      seeding.create(AccountMember, { accountId: ACCOUNT, userId: adult.id, role: 'guardian' });
    }
    // Profile mode needs the account's PIN first (devices/gate.test.ts sets one for real).
    seeding.create(ProfileGate, { accountId: ACCOUNT, pinHash: 'not-checked-here' });
    await seeding.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('the Owner pauses and resumes in the console, each an audited write; nothing is deleted', async () => {
    const pause = `/v1/admin/profiles/${first.id}/pause`;
    const paused = await call('POST', pause, owner);
    expect(paused.statusCode).toBe(200);
    const since = paused.json().pausedAt as string;
    expect(new Date(since).getTime()).toBeGreaterThan(Date.now() - 60_000);
    // Pausing again keeps the first time; opening the profile shows it.
    expect((await call('POST', pause, owner)).json()).toEqual({ pausedAt: since });
    const opened = await call('GET', `/v1/admin/profiles/${first.id}`, owner);
    expect(opened.json()).toMatchObject({ id: first.id, displayName: first.name, pausedAt: since });

    const resumed = await call('POST', `/v1/admin/profiles/${first.id}/resume`, owner);
    expect(resumed.json()).toEqual({ pausedAt: null });
    expect(await pausedAt(first.id)).toBeNull();
    expect(await em().count(Profile, { id: first.id, deletedAt: null })).toBe(1);

    for (const action of ['pause', 'resume']) {
      const rows = await auditRows(`profiles.${action}_profile`);
      expect(rows.length, action).toBeGreaterThan(0);
      expect(rows.at(-1)).toMatchObject({
        object_id: first.id,
        result: 'ok',
        actor_id: MINIMAL.owner.id,
      });
    }
    expect((await call('POST', `/v1/admin/profiles/${uuidv7()}/pause`, owner)).statusCode).toBe(
      404,
    );
  });

  it('refuses a paused profile’s device and its live sessions, then works after resume', async () => {
    const { secret, device: made } = await grant();
    const asFirst = device(secret, first.id);
    expect((await call('GET', '/v1/test/whoami', asFirst)).json()).toEqual({
      kind: 'profile',
      id: first.id,
    });
    await call('POST', `/v1/admin/profiles/${first.id}/pause`, owner);

    // Refused at once, whatever the grant's cache holds; the app shows its paused notice.
    const refused = await call('GET', '/v1/test/whoami', asFirst);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({
      code: 'profile_paused',
      messageKey: 'profiles.errors.profilePaused',
    });
    // No live session starts for it: not from the device, nor for a member naming it.
    const live = (headers: Headers, profileId?: string) =>
      call('POST', '/v1/test/live', headers, profileId ? { profileId } : {});
    expect((await live(asFirst)).json().code).toBe('profile_paused');
    expect((await live(member, first.id)).json().code).toBe('profile_paused');
    // The device itself, and the account's other profile, are untouched; nothing is deleted.
    expect((await call('GET', '/v1/device', device(secret))).statusCode).toBe(200);
    expect((await live(device(secret, second.id))).statusCode).toBe(200);
    expect(await em().count(Device, { id: made.id })).toBe(1);

    await call('POST', `/v1/admin/profiles/${first.id}/resume`, owner);
    expect((await call('GET', '/v1/test/whoami', asFirst)).statusCode).toBe(200);
    expect((await live(asFirst)).statusCode).toBe(200);
    expect((await live(member, first.id)).statusCode).toBe(200);
  });

  it('resends the email check in the member’s language; the new code replaces the earlier one', async () => {
    const url = `/v1/admin/accounts/${ACCOUNT}/members/${RUI.id}/email-check`;
    const send = async () => {
      const before = codeMails().length;
      expect((await call('POST', url, owner)).json()).toEqual({ ok: true });
      await vi.waitFor(() => expect(codeMails()).toHaveLength(before + 1), WAIT);
      const mail = codeMails().at(-1);
      expect(mail?.subject).toMatch(/^\d{6} es tu código de test$/);
      return mail?.subject.slice(0, 6) ?? '';
    };
    const earlier = await send();
    const code = await send();
    const verify = (otp: string) =>
      t.server.inject({
        method: 'POST',
        url: '/v1/auth/email-otp/verify-email',
        payload: { email: RUI.email, otp },
        headers: { origin: t.app.env.APE_APP_URL },
      });
    if (earlier !== code) expect((await verify(earlier)).json().code).toBe('INVALID_OTP');
    expect((await verify(code)).statusCode).toBe(200);
    expect((await em().findOneOrFail(User, { id: RUI.id })).emailVerified).toBe(true);

    // Confirmed: nothing to resend. Someone outside the account is not found.
    expect((await call('POST', url, owner)).json().code).toBe('email_confirmed');
    const outside = `/v1/admin/accounts/${uuidv7()}/members/${RUI.id}/email-check`;
    expect((await call('POST', outside, owner)).statusCode).toBe(404);
    const rows = await auditRows('identity.resend_email_check');
    expect(rows[0]).toMatchObject({ object_id: ACCOUNT, result: 'ok', actor_id: MINIMAL.owner.id });
  });
  it('through MCP each waits in AI drafts, saying what it changes, until a person approves', async () => {
    const { secret, device: made } = await grant();
    const asSecond = device(secret, second.id);
    const waits = async (method: Method, url: string) => {
      const res = await call(method, url, mcp);
      expect(res.statusCode, url).toBe(202);
      return res.json().waiting.itemId as string;
    };
    const pausing = await waits('POST', `/v1/admin/profiles/${second.id}/pause`);
    const resending = await waits(
      'POST',
      `/v1/admin/accounts/${ACCOUNT}/members/${NOA.id}/email-check`,
    );
    const removing = await waits('DELETE', `/v1/admin/devices/${made.id}`);

    // Nothing ran: the profile isn't paused, the device works, no code went out.
    expect(await pausedAt(second.id)).toBeNull();
    expect((await call('GET', '/v1/test/whoami', asSecond)).statusCode).toBe(200);
    expect(codeMails(NOA.email)).toHaveLength(0);
    // Each waiting call is audited with its item.
    const paused = await auditRows('profiles.pause_profile');
    expect(paused.at(-1)).toMatchObject({ result: 'ok', detail: { waiting: pausing } });

    // Each draft says what it changes by display ID, never by a name, a device's name or an address.
    expect((await draft(pausing)).json()).toMatchObject({
      action: 'profiles.pause_profile',
      title: 'Pause a profile',
      dial: 'ask_first',
      status: 'open',
      effects: [
        'Profile T-SEED02 is paused: no device can act as it, and no new live session starts for it.',
        'Nothing is deleted: its settings and history stay.',
      ],
      undo: 'Resume T-SEED02 in People.',
    });
    expect((await draft(resending)).json()).toMatchObject({
      action: 'identity.resend_email_check',
      title: 'Resend the email check',
      effects: [
        'A member of account A-MINI01 gets a new 6-digit code by email to confirm their address.',
        'An earlier code stops working.',
      ],
      undo: 'Nothing to undo: a code nobody uses simply expires.',
    });
    expect((await draft(removing)).json()).toMatchObject({
      action: 'devices.remove_device',
      title: 'Remove a device',
      effects: [
        'A device of account A-MINI01 stops working at once: its next request is refused.',
        'A live session open on it ends when it next reconnects, within a few minutes.',
      ],
      undo: 'A member can set it up again in the app.',
    });
    expect((await draft(pausing, { ...owner, 'accept-language': 'es' })).json()).toMatchObject({
      title: 'Pausar un perfil',
      undo: 'Reanuda T-SEED02 en Personas.',
    });
    for (const itemId of [pausing, resending, removing]) {
      const text = JSON.stringify((await draft(itemId)).json());
      expect(text).not.toMatch(/Leo Example|Noa|noa\.example|Kitchen tablet/);
    }
    // Always human: their dials never go past Ask first.
    const dials = (await call('GET', '/v1/admin/automation/dials', owner)).json().items;
    for (const action of [
      'identity.resend_email_check',
      'profiles.pause_profile',
      'profiles.resume_profile',
      'devices.remove_device',
    ]) {
      expect(dials.find((d: { action: string }) => d.action === action)).toMatchObject({
        alwaysHuman: true,
        dials: ['off', 'draft', 'ask_first'],
      });
    }

    // A person approves each, and it runs as the MCP client that asked (for the Owner).
    expect((await approve(pausing)).json()).toEqual({ resolution: 'approved' });
    expect((await call('GET', '/v1/test/whoami', asSecond)).json().code).toBe('profile_paused');
    await approve(await waits('POST', `/v1/admin/profiles/${second.id}/resume`));
    expect((await call('GET', '/v1/test/whoami', asSecond)).statusCode).toBe(200);
    await approve(resending);
    await vi.waitFor(() => expect(codeMails(NOA.email)).toHaveLength(1), WAIT);
    await approve(removing);
    expect((await call('GET', '/v1/test/whoami', asSecond)).json().code).toBe('device_unknown');
    const removed = await em().execute<{ via: string | null; detail: unknown }[]>(
      "select via, detail from audit_log where action = 'devices.remove_device' order by id",
    );
    expect(removed.at(-1)).toMatchObject({
      via: expect.stringMatching(/^mcp:/),
      detail: { approval: removing, approvedBy: MINIMAL.owner.id },
    });
    expect((await auditRows('devices.remove_device')).at(-1)).toMatchObject({
      object_id: made.id,
      actor_id: MINIMAL.owner.id,
    });
  });
});
