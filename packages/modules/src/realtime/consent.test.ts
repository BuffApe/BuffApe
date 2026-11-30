// A live session for a profile starts only while the profile's required consents are in force,
// whoever asks: a member (a parent's own device in member mode), an operator, or the profile on a
// device. They are read in the profile's own account. Made-up people only.
import type { AddressInfo } from 'node:net';
import { defineProduct } from '@buffcore/config';
import { route, zId } from '@buffcore/contracts';
import { CLOSE_CODES, LiveSessionStart } from '@buffcore/contracts/realtime';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ConsentConfig } from '../consent/config.ts';
import { Consent } from '../consent/entities.ts';
import { onConsentWithdrawn } from '../consent/points.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { Profile } from '../profiles/entities.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { deviceKindsModule, deviceOn, profileOn } from '../shared/test/kinds.ts';
import { defineRealtime } from './config.ts';
import { RtSession } from './entities.ts';
import { startSession } from './sessions.ts';

const ACCOUNT = MINIMAL.account.id;
const OTHER_ACCOUNT = uuidv7();
const OTHER_PROFILE = uuidv7();
const DEVICE = uuidv7();
const { first, second } = PROFILES;

/** A family product: a parent's consent per child and terms per account (required), photos not. */
const consent: ConsentConfig = {
  kinds: {
    parental: { label: 'parental', about: 'profile', required: true, text: 'p', methods: ['test'] },
    terms: { label: 'terms', about: 'account', required: true, text: 't', methods: ['test'] },
    photos: { label: 'photos', about: 'profile', text: 'f', methods: ['test'] },
  },
  methods: {},
};

/** The product's start route: a member, an operator, a preview and a device in profile mode. */
const start = route({
  method: 'POST',
  path: '/v1/test/live',
  body: z.object({ profileId: zId.optional(), preview: z.boolean().optional() }),
  response: LiveSessionStart,
  preview: true,
  actors: ['device', 'profile'],
  name: 'start_live',
});
/** The product's own withdrawal hook, and the failures reported, as they are heard. */
const heard: string[] = [];
const reported: string[] = [];
const testing = defineModule({
  key: 'testing',
  description: 'A live session start, and what the product hears.',
  routes: [handle(start, ({ body }, ctx) => startSession(ctx, body))],
  contributes: [onConsentWithdrawn.add(async (_ctx, { id }) => void heard.push(id))],
  hooks: {
    'server.onError': async (_error, report) => void reported.push(report.where ?? ''),
  },
});

type Headers = Record<string, string>;
const member = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT] });
const otherMember = actAs({ kind: 'member', id: uuidv7(), accountIds: [OTHER_ACCOUNT] });
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const preview = actAs({
  kind: 'member',
  id: MINIMAL.owner.id,
  accountIds: [],
  preview: { subject: { type: 'profile', id: PROFILES.test.id } },
});
const child = (profileId: string) => actAs(profileOn(DEVICE, ACCOUNT, profileId));
const device = actAs(deviceOn(DEVICE, ACCOUNT, [first.id]));

/** An app with profiles, realtime and `consent` as given, seeded, plus another account's profile. */
async function familyApp(config: ConsentConfig): Promise<TestApp> {
  const product = defineProduct({
    name: 'test',
    buffcore: '0.7.0',
    platforms: ['web'],
    locales: ['en'],
    features: ['profiles', 'consent', 'realtime'],
  });
  const t = await createTestApp({
    modules: [
      ...buffcoreModules(product, {
        profiles: { displayPrefix: 'T', settings: z.object({}) },
        consent: config,
        realtime: defineRealtime({ path: '/v1/test/ws', messages: [], ticketSeconds: 60 }),
      }),
      testing,
      deviceKindsModule,
    ],
    product,
  });
  const em = t.app.orm.em.fork();
  await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
  em.create(Account, { id: OTHER_ACCOUNT, displayId: 'T-OTHER1', kind: 'default' });
  em.create(Profile, {
    ...{ id: OTHER_PROFILE, displayId: 'T-OTHER2', accountId: OTHER_ACCOUNT },
    ...{ displayName: 'Kai Other', locale: 'en', settings: {} },
  });
  await em.flush();
  return t;
}

describe('a live session needs the profile’s required consents', () => {
  let t: TestApp;
  let port: number;
  let terms: string;
  const begin = (headers: Headers, body: object = {}) =>
    t.server.inject({ method: 'POST', url: '/v1/test/live', headers, payload: body });
  const withdraw = (consentId: string) =>
    t.server.inject({ method: 'POST', url: `/v1/consents/${consentId}/withdraw`, headers: member });
  const renew = (sessionId: string, headers: Headers = member) =>
    t.server.inject({ method: 'POST', url: `/v1/realtime/sessions/${sessionId}/ticket`, headers });
  /** Start a session, open its socket and say hello: the session, and how its socket closed. */
  const live = async (headers: Headers, profileId: string) => {
    const { sessionId, wsTicket } = (
      await begin(headers, { profileId })
    ).json() as LiveSessionStart;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/test/ws?ticket=${wsTicket}`);
    const welcomed = new Promise((resolve) => ws.addEventListener('message', resolve));
    const closed = new Promise<number>((resolve) =>
      ws.addEventListener('close', (event) => resolve(event.code)),
    );
    await new Promise((resolve) => ws.addEventListener('open', resolve));
    const at = new Date().toISOString();
    ws.send(
      JSON.stringify({ t: 'hello', id: uuidv7(), seq: 1, sid: sessionId, at, lastServerSeq: 0 }),
    );
    await welcomed;
    return { sessionId, ws, closed };
  };
  const sessionsOf = (profileId: string) => t.app.orm.em.fork().count(RtSession, { profileId });
  /** A record in force, as a member's give writes it. */
  const given = async (accountId: string, kind: string, profileId: string | null = null) => {
    const em = t.app.orm.em.fork();
    const row = em.create(Consent, {
      ...{ accountId, profileId, kind, method: 'test', reference: 'test' },
      ...{ textVersionId: uuidv7(), textVersionNo: 1, textLocale: 'en' },
      givenBy: MINIMAL.member.id,
    });
    await em.flush();
    return row.id;
  };

  beforeAll(async () => {
    t = await familyApp(consent);
    await t.server.listen({ port: 0, host: '127.0.0.1' });
    port = (t.server.server.address() as AddressInfo).port;
    terms = await given(ACCOUNT, 'terms');
    await given(OTHER_ACCOUNT, 'parental', OTHER_PROFILE);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('refuses a profile without one, whoever asks, and records no session', async () => {
    const refusal = {
      code: 'consent_required',
      details: { profileId: first.id, kinds: ['parental'] },
    };
    for (const headers of [member, owner, child(first.id)]) {
      const res = await begin(headers, { profileId: first.id });
      expect(res.statusCode, res.body).toBe(403);
      expect(res.json()).toMatchObject(refusal);
    }
    // The profile on its device starts its own session, naming it or not.
    expect((await begin(child(first.id))).json()).toMatchObject(refusal);
    expect(await sessionsOf(first.id)).toBe(0);
    // A device with no profile picked starts none, as before.
    expect((await begin(device, { profileId: first.id })).statusCode).toBe(403);
  });

  it('starts once it is in force, asks nothing of a kind that isn’t required, and refuses again after a withdrawal', async () => {
    const record = await given(ACCOUNT, 'parental', second.id);
    // `photos` was never given: it isn't required.
    for (const headers of [member, owner, child(second.id)]) {
      const res = await begin(headers, { profileId: second.id });
      expect(res.statusCode, res.body).toBe(200);
    }
    const withdrawn = await withdraw(record);
    expect(withdrawn.statusCode, withdrawn.body).toBe(200);
    expect((await begin(member, { profileId: second.id })).json()).toMatchObject({
      code: 'consent_required',
      details: { profileId: second.id, kinds: ['parental'] },
    });
  });

  it('reads the consents in the profile’s own account, never the asker’s', async () => {
    // The member's account has its terms; the other account, where the profile is, has none.
    for (const headers of [member, otherMember]) {
      expect((await begin(headers, { profileId: OTHER_PROFILE })).json()).toMatchObject({
        code: 'consent_required',
        details: { profileId: OTHER_PROFILE, kinds: ['terms'] },
      });
    }
    await given(OTHER_ACCOUNT, 'terms');
    expect((await begin(otherMember, { profileId: OTHER_PROFILE })).statusCode).toBe(200);
  });

  it('refuses an unknown profile, and needs none for a test profile’s preview', async () => {
    const unknown = uuidv7();
    expect((await begin(member, { profileId: unknown })).json()).toMatchObject({
      code: 'consent_required',
      details: { profileId: unknown, kinds: ['parental', 'terms'] },
    });
    const res = await begin(preview, { profileId: PROFILES.test.id });
    expect(res.statusCode, res.body).toBe(200);
  });

  it('ends the open sessions a withdrawal leaves without a required consent, wherever they are', async () => {
    const parental = await given(ACCOUNT, 'parental', first.id);
    const photos = await given(ACCOUNT, 'photos', first.id);
    const mine = await live(member, first.id);
    const its = await live(child(first.id), first.id);
    const others = await live(otherMember, OTHER_PROFILE);

    // A kind that isn't required: the sessions go on.
    expect((await withdraw(photos)).statusCode).toBe(200);
    expect((await renew(mine.sessionId)).statusCode).toBe(200);
    expect(mine.ws.readyState).toBe(WebSocket.OPEN);

    // The parent's consent: both of the profile's sessions end at once, and can't be renewed.
    expect((await withdraw(parental)).statusCode).toBe(200);
    expect(await mine.closed).toBe(CLOSE_CODES.ended);
    expect(await its.closed).toBe(CLOSE_CODES.ended);
    expect((await renew(mine.sessionId)).json()).toMatchObject({ code: 'session_ended' });
    const ended = await t.app.orm.em
      .fork()
      .find(RtSession, { id: [mine.sessionId, its.sessionId] });
    expect(ended.map((s) => s.outcome)).toEqual(['consent_withdrawn', 'consent_withdrawn']);
    // Another account's profile is untouched.
    expect(others.ws.readyState).toBe(WebSocket.OPEN);

    // A required kind about the account ends the sessions of each of its profiles.
    await given(ACCOUNT, 'parental', first.id);
    const again = await live(member, first.id);
    expect((await withdraw(terms)).statusCode).toBe(200);
    expect(await again.closed).toBe(CLOSE_CODES.ended);
    others.ws.close();
    await vi.waitFor(() => expect(others.ws.readyState).toBe(WebSocket.CLOSED));
  });

  it('reports a failure to end them, and the product still hears of the withdrawal', async () => {
    const again = await given(ACCOUNT, 'terms');
    const session = await live(member, first.id);
    vi.spyOn(t.app.redis, 'publish').mockRejectedValueOnce(new Error('redis is away'));
    expect((await withdraw(again)).statusCode).toBe(200);
    expect(heard).toContain(again);
    await vi.waitFor(() => expect(reported).toContain('realtime consent withdrawn'));
    // Recorded as ended before the socket was told: no ticket opens it again.
    expect((await renew(session.sessionId)).json()).toMatchObject({ code: 'session_ended' });
    session.ws.close();
  });

  it('ends an old session for an account-bound test profile on account consent withdrawal', async () => {
    const em = t.app.orm.em.fork();
    const profile = em.create(Profile, {
      accountId: ACCOUNT,
      displayId: 'T-LEGACY',
      displayName: 'Legacy test',
      locale: 'en',
      settings: {},
      isTest: true,
    });
    const session = em.create(RtSession, { userId: MINIMAL.member.id, profileId: profile.id });
    await em.flush();
    const record = await given(ACCOUNT, 'terms');
    expect((await withdraw(record)).statusCode).toBe(200);
    expect(await em.fork().findOneOrFail(RtSession, { id: session.id })).toMatchObject({
      endedAt: expect.any(Date),
      outcome: 'consent_withdrawn',
    });
  });

  it('asks nothing of a session for no profile', async () => {
    expect((await begin(member)).statusCode).toBe(200);
  });
});

describe('a product with no required consent kinds', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await familyApp({ kinds: {}, methods: {} });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('starts a profile’s session as before', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/test/live',
      headers: member,
      payload: { profileId: first.id },
    });
    expect(res.statusCode, res.body).toBe(200);
  });
});
