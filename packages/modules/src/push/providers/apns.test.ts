import { generateKeyPairSync, type KeyObject, verify } from 'node:crypto';
import { createServer, type Http2Server, type IncomingHttpHeaders } from 'node:http2';
import type { AddressInfo } from 'node:net';
import type { TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../../identity/auth.ts';
import { MINIMAL } from '../../identity/seeds.ts';
import { runTest, setFields, turnOn } from '../../ops/services-admin.ts';
import { sendPush } from '../send.ts';
import { mia, olivia, pushApp } from '../testing.ts';
import { APNS_TEST_TOKEN, apnsProvider, closeApns } from './apns.ts';

/** A fake APNs: an HTTP/2 server (cleartext) that records each request and answers `reply`. */
interface Seen {
  server: 'production' | 'sandbox';
  headers: IncomingHttpHeaders;
  body: string;
}
const seen: Seen[] = [];
let reply: { status: number; body?: object } = { status: 200 };

async function fakeApns(name: Seen['server']): Promise<{ server: Http2Server; origin: string }> {
  const server = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      body += chunk;
    });
    req.on('end', () => {
      seen.push({ server: name, headers: req.headers, body });
      res.writeHead(reply.status, { 'apns-id': 'made-up-apns-id' });
      res.end(reply.body ? JSON.stringify(reply.body) : '');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const KEY_ID = 'MADEUPKEY1';
const TEAM_ID = 'MADEUPTEAM';
const BUNDLE = 'test.example.app';

describe('the APNs provider', () => {
  let t: TestApp;
  let publicKey: KeyObject;
  let privateKey: string;
  const servers: Http2Server[] = [];
  const ownerCtx = () =>
    t.app.ctx({ actor: { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] } });
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const register = async (headers: Record<string, string>, token: string) => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/push/tokens',
      headers,
      payload: { kind: 'apns', token },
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
  const fields = () => ({ keyId: KEY_ID, teamId: TEAM_ID, bundleId: BUNDLE, privateKey });
  const test = async (given: Record<string, string>) => {
    const ctx = ownerCtx();
    await setFields(ctx, 'apns', given);
    return (await runTest(ctx, 'apns')).lastTest;
  };

  beforeAll(async () => {
    const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    publicKey = keys.publicKey;
    privateKey = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    const production = await fakeApns('production');
    const sandbox = await fakeApns('sandbox');
    servers.push(production.server, sandbox.server);
    const apns = apnsProvider({ production: production.origin, sandbox: sandbox.origin });
    t = await pushApp(undefined, { providers: [apns] });
    const ctx = ownerCtx();
    await setFields(ctx, 'apns', fields());
    await turnOn(ctx, 'apns');
  });
  afterAll(async () => {
    closeApns();
    await Promise.all(servers.map((s) => new Promise((resolve) => s.close(resolve))));
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    closeApns();
    seen.length = 0;
    reply = { status: 200 };
    await sql('delete from push_tokens');
    await setFields(ownerCtx(), 'apns', { ...fields(), environment: '' });
  });

  it('posts the alert over HTTP/2 with a JWT signed by the .p8 key, to production', async () => {
    await register(mia, 'iphone-1');
    expect(await pushToMia()).toEqual({ status: 'sent' });
    const [request] = seen as [Seen];
    expect(request.server).toBe('production');
    expect(request.headers).toMatchObject({
      ':method': 'POST',
      ':path': '/3/device/iphone-1',
      'apns-topic': BUNDLE,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'content-type': 'application/json',
    });
    expect(JSON.parse(request.body)).toEqual({
      aps: { alert: { title: 'Your note is ready', body: 'Open it.' } },
      notificationId: 'n-1',
      link: '/notes',
    });

    const auth = String(request.headers.authorization);
    expect(auth.startsWith('bearer ')).toBe(true);
    const [header, claims, signature] = auth.slice(7).split('.') as [string, string, string];
    const signed = verify(
      'sha256',
      Buffer.from(`${header}.${claims}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    );
    expect(signed).toBe(true);
    const part = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    expect(part(header)).toEqual({ alg: 'ES256', typ: 'JWT', kid: KEY_ID });
    expect(part(claims)).toEqual({ iss: TEAM_ID, iat: expect.any(Number) });

    // The next message reuses the signed token.
    await pushToMia();
    expect(seen[1]?.headers.authorization).toBe(auth);
  });

  it("gives the send job's key as the collapse ID, so a message sent again replaces the first", async () => {
    await register(mia, 'iphone-1');
    const key = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
    await pushToMia();
    await sendPush(t.app.ctx(), {
      notificationId: 'n-1',
      to: { kind: 'member', id: MINIMAL.member.id },
      title: 'Your note is ready',
      body: 'Open it.',
      idempotencyKey: key,
    });
    expect(seen.map((s) => s.headers['apns-collapse-id'])).toEqual([undefined, key]);
  });

  it('sends to the sandbox when the Owner sets it, and refuses another environment', async () => {
    await register(mia, 'iphone-dev');
    await setFields(ownerCtx(), 'apns', { environment: 'sandbox' });
    expect(await pushToMia()).toEqual({ status: 'sent' });
    expect(seen.map((s) => s.server)).toEqual(['sandbox']);
    expect(await test({ environment: 'staging' })).toMatchObject({
      ok: false,
      reason: 'The environment is production or sandbox',
    });
  });

  it('drops a token Apple answers 410 Unregistered', async () => {
    await register(mia, 'iphone-gone');
    reply = { status: 410, body: { reason: 'Unregistered', timestamp: 1 } };
    expect(await pushToMia()).toEqual({ status: 'failed', reason: 'dead_token' });
    expect(await sql('select id from push_tokens')).toEqual([]);
  });

  it('keeps a token Apple answers BadDeviceToken: a wrong environment must not delete tokens', async () => {
    await register(mia, 'iphone-other-environment');
    reply = { status: 400, body: { reason: 'BadDeviceToken' } };
    expect(await pushToMia()).toEqual({
      status: 'failed',
      reason: 'APNs refused the message (status 400, BadDeviceToken)',
    });
    expect(await sql('select id from push_tokens')).toHaveLength(1);
  });

  it('keeps a token Apple refused for another reason, and signs a new JWT after a 403', async () => {
    await register(mia, 'iphone-1');
    reply = { status: 403, body: { reason: 'ExpiredProviderToken' } };
    expect(await pushToMia()).toEqual({
      status: 'failed',
      reason: 'APNs refused the message (status 403, ExpiredProviderToken)',
    });
    expect(await sql('select id from push_tokens')).toHaveLength(1);
    // A new JWT is signed (its iat may be the same second; the signature differs).
    reply = { status: 200 };
    await pushToMia();
    expect(seen[1]?.headers.authorization).not.toBe(seen[0]?.headers.authorization);
  });

  it('tests the credentials alone with a token no phone has: BadDeviceToken passes', async () => {
    reply = { status: 400, body: { reason: 'BadDeviceToken' } };
    expect(await test({})).toMatchObject({ ok: true, reason: null });
    expect(seen.map((s) => s.headers[':path'])).toEqual([`/3/device/${APNS_TEST_TOKEN}`]);
  });

  it("fails the test with Apple's reason when the credentials are refused", async () => {
    reply = { status: 403, body: { reason: 'InvalidProviderToken' } };
    expect(await test({})).toMatchObject({
      ok: false,
      reason: 'APNs refused the message (status 403, InvalidProviderToken)',
    });
    expect(await test({ privateKey: 'not a key' })).toMatchObject({
      ok: false,
      reason: "The private key isn't a valid PEM key",
    });
  });

  it('fails the test when APNs cannot be reached', async () => {
    const unreachable = apnsProvider({
      production: 'http://127.0.0.1:1',
      sandbox: 'http://127.0.0.1:1',
    });
    const result = await unreachable.service.test(ownerCtx(), fields()).catch((e: Error) => e);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toMatch(/^APNs could not be reached/);
  });

  it("sends the test to the Owner's own iPhone, in the Owner's language", async () => {
    await register(olivia, 'owner-iphone');
    expect(await test({})).toMatchObject({ ok: true });
    expect(seen[0]?.headers[':path']).toBe('/3/device/owner-iphone');
    expect(JSON.parse(seen[0]?.body ?? '')).toMatchObject({
      aps: { alert: { title: 'A test from test' } },
    });
  });
});
