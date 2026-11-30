// The gate's message steps: "note ready" reaches the member by email (the outbox), push (fake push)
// and in-app, in their language; a signed delivery event marks an email Resend sent delivered; the
// Owner turns Resend on with a made-up key, which shows only as set and fails its test, and with
// it off again email goes back to the outbox. Each answers what it measured.
import { randomBytes } from 'node:crypto';
import { fakePushes } from '../../packages/modules/src/push/index.ts';
import { signSvix } from '../../packages/server/src/testing.ts';
import type { Family } from './family.ts';
import { check, type Result, result } from './result.ts';
import { ACCEPTED_KEY, type Stack, until, wait } from './stack.ts';

type Row = {
  id: string;
  channel: string;
  status: string;
  locale: string;
  message_id: string | null;
};

/** Services are read through a 5-second cache, in the API and on the worker. */
const CACHE_MS = 6000;

/** The profile writes a note on the device; answers the "note ready" rows it caused, once sent. */
async function noteFromDevice(s: Stack, family: Family, body: string): Promise<Row[]> {
  const before = await s.sql<{ id: string }>(
    "select id from notifications where kind = 'notes.ready'",
  );
  const wrote = await s.device(family.secret, family.profileId)('POST', '/v1/notes', { body });
  if (wrote.status !== 200) throw new Error(`the profile's note answered ${wrote.status}`);
  const seen = new Set(before.map((b) => b.id));
  return until(
    async () =>
      (
        await s.sql<Row>(
          "select id, channel, status, locale, message_id from notifications where kind = 'notes.ready' order by channel",
        )
      ).filter((row) => !seen.has(row.id)),
    (rows) => rows.length === 3 && rows.every((row) => !['queued', 'held'].includes(row.status)),
  );
}

/** 3. A note written on the device reaches the member on all three channels, in Spanish. */
export async function threeChannels(s: Stack, family: Family): Promise<Result> {
  const r = result();
  check(
    r,
    (await s.member('PATCH', '/v1/me', { locale: 'es' })).status === 200,
    'the member picks Spanish',
  );
  const token = { kind: 'fcm', token: `made-up-fcm-${randomBytes(6).toString('hex')}` };
  check(
    r,
    (await s.member('POST', '/v1/push/tokens', token)).status === 200,
    'a push token registers',
  );
  const rows = await noteFromDevice(s, family, 'Drew a fox with a long scarf');
  r.measured.rows = rows.map((row) => `${row.channel}: ${row.status} (${row.locale})`);
  check(
    r,
    rows.every((row) => row.status === 'sent' && row.locale === 'es'),
    'every channel sent, in Spanish',
  );

  const mail = s.worker.outbox.findLast((m) => m.template === 'notes.ready');
  r.measured.email = mail && { subject: mail.subject, to: mail.to };
  check(
    r,
    mail?.subject === 'Una nota nueva en playground',
    'the email is in Spanish, in the outbox',
  );
  const push = fakePushes(s.worker).at(-1);
  r.measured.push = push && {
    title: push.title,
    body: push.body,
    tokens: push.tokens.map((t) => t.kind),
  };
  check(
    r,
    push?.title === 'Una nota nueva' && push.tokens.length === 1,
    'fake push took it, in Spanish',
  );
  const list = await s.member('GET', '/v1/notifications');
  const unread = await s.member('GET', '/v1/notifications/unread-count');
  r.measured.inApp = { title: list.json?.items?.[0]?.title, unread: unread.json?.count };
  check(r, list.json?.items?.[0]?.title === 'Una nota nueva', 'the in-app list has it, in Spanish');
  return r;
}

const WEBHOOK_SECRET = `whsec_${randomBytes(24).toString('base64')}`;
const FROM = 'Playground <notes@example.test>';

/** 4. With Resend on (played by fakeHttp), an email gets its message ID; a signed event delivers it. */
export async function deliveryEvent(s: Stack, family: Family): Promise<Result> {
  const r = result();
  const fields = { from: FROM, apiKey: ACCEPTED_KEY, webhookSecret: WEBHOOK_SECRET };
  check(
    r,
    (await s.owner('PATCH', '/v1/admin/services/resend', { fields })).status === 200,
    'Resend is set',
  );
  check(r, (await s.owner('POST', '/v1/admin/services/resend/on')).status === 200, 'Resend is on');
  await wait(CACHE_MS);
  const rows = await noteFromDevice(s, family, 'A second note, for Resend');
  const email = rows.find((row) => row.channel === 'email');
  r.measured.sent = email && { status: email.status, messageId: email.message_id };
  check(r, Boolean(email?.message_id?.startsWith('gate-resend-')), 'Resend answered a message ID');

  const body = JSON.stringify({ type: 'email.delivered', data: { email_id: email?.message_id } });
  const post = (headers: Record<string, string>) =>
    s.call(
      'POST',
      '/v1/webhooks/resend',
      { 'content-type': 'application/json', ...headers },
      Buffer.from(body),
    );
  const forged = await post(signSvix(body, `whsec_${randomBytes(24).toString('base64')}`));
  check(r, forged.status === 401, `a bad signature is refused (${forged.status})`);
  const signed = await post(signSvix(body, WEBHOOK_SECRET));
  check(r, signed.status === 204, `the signed event is taken (${signed.status})`);
  const [after] = await s.sql<{ status: string }>('select status from notifications where id = ?', [
    email?.id,
  ]);
  r.measured.after = after?.status;
  check(r, after?.status === 'delivered', 'the email is marked delivered');
  check(
    r,
    (await s.owner('POST', '/v1/admin/services/resend/off')).status === 200,
    'Resend is off again',
  );
  return r;
}

/** 5. A made-up key shows only as set and fails its test; with Resend off, email goes to the outbox. */
export async function madeUpKey(s: Stack, family: Family): Promise<Result> {
  const r = result();
  const key = `re_made_up_${randomBytes(8).toString('hex')}`;
  const set = await s.owner('PATCH', '/v1/admin/services/resend', { fields: { apiKey: key } });
  check(r, set.status === 200, `the key is set (${set.status})`);
  check(r, (await s.owner('POST', '/v1/admin/services/resend/on')).status === 200, 'Resend is on');
  const listed = await s.owner('GET', '/v1/admin/services');
  const resend = listed.json?.items?.find((x: { key: string }) => x.key === 'resend');
  const apiKey = resend?.fields?.find((f: { key: string }) => f.key === 'apiKey');
  r.measured.apiKeyShown = apiKey && { set: apiKey.set, value: apiKey.value };
  check(r, apiKey?.set === true && apiKey.value === null, 'the key shows only as set');
  check(r, !JSON.stringify(listed.json).includes(key), 'the key is in no answer');
  const audit = await s.sql<{ n: number }>(
    'select count(*)::int n from audit_log a where a::text like ?',
    [`%${key}%`],
  );
  check(r, audit[0]?.n === 0, 'the key is in no audit row');

  const tested = await s.owner('POST', '/v1/admin/services/resend/test');
  const last = tested.json?.lastTest ?? tested.json;
  r.measured.test = { ok: last?.ok, reason: last?.reason };
  check(r, last?.ok === false, 'the test send reports it failed');

  check(
    r,
    (await s.owner('POST', '/v1/admin/services/resend/off')).status === 200,
    'Resend is off',
  );
  await wait(CACHE_MS);
  const before = s.worker.outbox.length;
  const rows = await noteFromDevice(s, family, 'A third note, for the outbox');
  const email = rows.find((row) => row.channel === 'email');
  r.measured.offAgain = {
    status: email?.status,
    messageId: email?.message_id,
    outbox: s.worker.outbox.length - before,
  };
  check(r, email?.status === 'sent' && email.message_id === null, 'the email went without Resend');
  check(r, s.worker.outbox.length === before + 1, 'the email is in the outbox');
  return r;
}
