import { generateKeyPairSync, type KeyObject, verify } from 'node:crypto';
import { fakeHttp, type HttpRequest } from '@buffcore/server';
import type { TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../../identity/auth.ts';
import { MINIMAL } from '../../identity/seeds.ts';
import { runTest, setFields, turnOn } from '../../ops/services-admin.ts';
import { sendPush } from '../send.ts';
import { mia, olivia, pushApp } from '../testing.ts';
import { FCM_SCOPE, FCM_TOKEN_URL, fcm, fcmMessage, fcmSendUrl, forgetFcmTokens } from './fcm.ts';

/** Made-up credentials: a throwaway key made here, a project and account that don't exist. */
const PROJECT = 'made-up-project';
const SEND_URL = fcmSendUrl(PROJECT);

type Reply = { status?: number; body?: unknown };
let tokenReply: Reply = { body: { access_token: 'made-up-access-token', expires_in: 3599 } };
let sendReply: Reply = { body: { name: 'projects/made-up-project/messages/1' } };

const http = fakeHttp({
  [`POST ${FCM_TOKEN_URL}`]: () => tokenReply,
  [`POST ${SEND_URL}`]: () => sendReply,
});

const unregistered = {
  status: 404,
  body: {
    error: {
      code: 404,
      status: 'NOT_FOUND',
      message: 'Requested entity was not found.',
      details: [
        {
          '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError',
          errorCode: 'UNREGISTERED',
        },
      ],
    },
  },
};

/** A JWT's parts, its signature checked against the key. */
function readJwt(jwt: string, key: KeyObject) {
  const [header, claims, signature] = jwt.split('.') as [string, string, string];
  const signed = verify(
    'sha256',
    Buffer.from(`${header}.${claims}`),
    key,
    Buffer.from(signature, 'base64url'),
  );
  const part = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
  return { signed, header: part(header), claims: part(claims) };
}

describe('the FCM provider', () => {
  let t: TestApp;
  let publicKey: KeyObject;
  let account: string;
  const ownerCtx = () =>
    t.app.ctx({ actor: { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] } });
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const register = async (headers: Record<string, string>, token: string) => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/push/tokens',
      headers,
      payload: { kind: 'fcm', token },
    });
    expect(res.statusCode).toBe(200);
  };
  const pushToMia = () =>
    sendPush(t.app.ctx(), {
      notificationId: 'n-1',
      to: { kind: 'member', id: MINIMAL.member.id },
      title: 'Your note is ready',
      body: 'Open it.',
      link: '/notes',
    });
  const calls = (url: string) => http.calls.filter((c) => c.url === url);
  const test = async (fields: Record<string, string>) => {
    const ctx = ownerCtx();
    await setFields(ctx, 'fcm', fields);
    return (await runTest(ctx, 'fcm')).lastTest;
  };

  beforeAll(async () => {
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
    publicKey = keys.publicKey;
    account = JSON.stringify({
      type: 'service_account',
      project_id: PROJECT,
      client_email: 'push@made-up-project.example.test',
      private_key: keys.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    });
    t = await pushApp(undefined, { providers: [fcm], http });
    const ctx = ownerCtx();
    await setFields(ctx, 'fcm', { projectId: PROJECT, serviceAccount: account });
    await turnOn(ctx, 'fcm');
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    forgetFcmTokens();
    http.calls.length = 0;
    tokenReply = { body: { access_token: 'made-up-access-token', expires_in: 3599 } };
    sendReply = { body: { name: 'projects/made-up-project/messages/1' } };
    await sql('delete from push_tokens');
    await setFields(ownerCtx(), 'fcm', { projectId: PROJECT, serviceAccount: account });
  });

  it('gets an access token with a JWT signed by the service account, and keeps it', async () => {
    await register(mia, 'android-1');
    expect(await pushToMia()).toEqual({ status: 'sent' });
    const [exchange] = calls(FCM_TOKEN_URL) as [HttpRequest];
    expect(exchange.headers).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
    const form = new URLSearchParams(exchange.body as string);
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const jwt = readJwt(form.get('assertion') ?? '', publicKey);
    expect(jwt.signed).toBe(true);
    expect(jwt.header).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(jwt.claims).toMatchObject({
      iss: 'push@made-up-project.example.test',
      scope: FCM_SCOPE,
      aud: FCM_TOKEN_URL,
    });
    expect(jwt.claims.exp - jwt.claims.iat).toBe(3600);

    // The next message uses the same access token.
    expect(await pushToMia()).toEqual({ status: 'sent' });
    expect(calls(FCM_TOKEN_URL)).toHaveLength(1);
    expect(calls(SEND_URL)).toHaveLength(2);
  });

  it('posts one message for Android, iOS and the web to FCM HTTP v1 with the access token', async () => {
    await register(mia, 'any-platform-1');
    await pushToMia();
    const [message] = calls(SEND_URL) as [HttpRequest];
    expect(message.method).toBe('POST');
    expect(message.headers).toEqual({ authorization: 'Bearer made-up-access-token' });
    const notification = { title: 'Your note is ready', body: 'Open it.' };
    expect(message.body).toEqual({
      message: {
        token: 'any-platform-1',
        notification,
        data: { notificationId: 'n-1', link: '/notes' },
        // Android: delivered at once, not batched.
        android: { priority: 'high' },
        // iOS: an alert now, with the default sound.
        apns: { headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } },
        // The web: a path is no link FCM accepts, so none.
        webpush: { notification },
      },
    });
  });

  it("gives the web notification its link when it is https, and no data link when there's none", async () => {
    await register(mia, 'browser-1');
    const to = { kind: 'member' as const, id: MINIMAL.member.id };
    const base = { notificationId: 'n-2', to, title: 'T', body: 'B' };
    await sendPush(t.app.ctx(), { ...base, link: 'https://app.example.test/notes' });
    await sendPush(t.app.ctx(), base);
    const [linked, bare] = calls(SEND_URL).map((c) => (c.body as { message: object }).message);
    expect(linked).toMatchObject({
      data: { notificationId: 'n-2', link: 'https://app.example.test/notes' },
      webpush: {
        notification: { title: 'T', body: 'B' },
        fcm_options: { link: 'https://app.example.test/notes' },
      },
    });
    expect(bare).toMatchObject({ data: { notificationId: 'n-2' }, webpush: { notification: {} } });
    expect(JSON.stringify(bare)).not.toContain('link');
  });

  it('opens the full https URL on the web, and gives the app the path', () => {
    const message = { notificationId: 'n-3', title: 'T', body: 'B', link: '/notes' };
    const url = 'https://app.example.test/notes';
    expect(fcmMessage('browser-2', { ...message, url })).toMatchObject({
      data: { notificationId: 'n-3', link: '/notes' },
      webpush: { fcm_options: { link: url } },
    });
    // A development URL is http: FCM would refuse it, so none.
    const local = fcmMessage('browser-2', { ...message, url: 'http://localhost:4302/notes' });
    expect(local.webpush).toEqual({ notification: { title: 'T', body: 'B' } });
  });

  it("gives the send job's key as each platform's tag or collapse ID, never Android's collapse key", () => {
    const key = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
    const message = { notificationId: 'n-4', title: 'T', body: 'B', idempotencyKey: key };
    const sent = fcmMessage('any-platform-2', message);
    expect(sent).toMatchObject({
      android: { priority: 'high', notification: { tag: key } },
      apns: { headers: { 'apns-priority': '10', 'apns-collapse-id': key } },
      webpush: { notification: { title: 'T', body: 'B', tag: key } },
    });
    expect(JSON.stringify(sent)).not.toContain('collapse_key');
  });

  it("serves Firebase's web config in the push setup once every web field is set", async () => {
    const setup = async () =>
      (await t.server.inject({ method: 'GET', url: '/v1/push/setup', headers: mia })).json();
    expect(await setup()).toEqual({
      kinds: ['fcm'],
      firebase: null,
      webPushKey: null,
      fake: false,
    });
    const web = {
      webApiKey: 'made-up-web-api-key',
      webAppId: '1:000000000000:web:made-up',
      messagingSenderId: '000000000000',
    };
    await setFields(ownerCtx(), 'fcm', web);
    // One web field still missing: no config.
    expect((await setup()).firebase).toBeNull();
    await setFields(ownerCtx(), 'fcm', { vapidKey: 'made-up-vapid-public-key' });
    expect((await setup()).firebase).toEqual({
      apiKey: 'made-up-web-api-key',
      appId: '1:000000000000:web:made-up',
      messagingSenderId: '000000000000',
      projectId: PROJECT,
      vapidKey: 'made-up-vapid-public-key',
    });
    const blank = { webApiKey: '', webAppId: '', messagingSenderId: '', vapidKey: '' };
    await setFields(ownerCtx(), 'fcm', blank);
  });

  it('drops a token FCM says is unregistered, and keeps one it refused for another reason', async () => {
    await register(mia, 'android-gone');
    sendReply = unregistered;
    expect(await pushToMia()).toEqual({ status: 'failed', reason: 'dead_token' });
    expect(await sql('select id from push_tokens')).toEqual([]);

    await register(mia, 'android-1');
    sendReply = { status: 404, body: { error: { status: 'NOT_FOUND', message: 'No project' } } };
    expect(await pushToMia()).toEqual({
      status: 'failed',
      reason: 'FCM refused the message (status 404, NOT_FOUND: No project)',
    });
    expect(await sql('select id from push_tokens')).toHaveLength(1);
  });

  it('asks for a new access token after FCM refuses the one it has', async () => {
    await register(mia, 'android-1');
    sendReply = { status: 401, body: { error: { status: 'UNAUTHENTICATED' } } };
    expect((await pushToMia())?.status).toBe('failed');
    sendReply = { body: {} };
    expect(await pushToMia()).toEqual({ status: 'sent' });
    expect(calls(FCM_TOKEN_URL)).toHaveLength(2);
  });

  it('tests the credentials alone when the Owner has no Android device', async () => {
    expect(await test({})).toMatchObject({ ok: true, reason: null });
    expect(calls(FCM_TOKEN_URL)).toHaveLength(1);
    expect(calls(SEND_URL)).toEqual([]);
  });

  it("fails the test with Google's reason when the credentials are refused", async () => {
    tokenReply = {
      status: 400,
      body: { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' },
    };
    expect(await test({})).toMatchObject({
      ok: false,
      reason:
        'Google refused the service account (status 400, invalid_grant: Invalid JWT Signature.)',
    });
    expect(await test({ serviceAccount: '{not json' })).toMatchObject({
      ok: false,
      reason: "The service account key isn't valid JSON",
    });
    const noKey = JSON.stringify({ client_email: 'push@made-up-project.example.test' });
    expect(await test({ serviceAccount: noKey })).toMatchObject({
      ok: false,
      reason: 'The service account key has no client_email or private_key',
    });
    const badKey = JSON.stringify({ client_email: 'x@example.test', private_key: 'not a key' });
    expect(await test({ serviceAccount: badKey })).toMatchObject({
      ok: false,
      reason: "The private key isn't a valid PEM key",
    });
  });

  it("sends the test to the Owner's own Android devices, in the Owner's language", async () => {
    await register(olivia, 'owner-android');
    expect(await test({})).toMatchObject({ ok: true });
    const [message] = calls(SEND_URL) as [HttpRequest];
    expect(message.body).toMatchObject({
      message: { token: 'owner-android', notification: { title: 'A test from test' } },
    });

    sendReply = unregistered;
    expect(await test({})).toMatchObject({ ok: false, reason: 'dead_token' });
    expect(await sql('select id from push_tokens')).toEqual([]);
  });
});
