// The gate's data steps: the member uploads an image that is processed and whose original is
// deleted, and puts it on a note; exports the account and downloads the ZIP; deletes the account,
// which is gone after the hold (one minute here), with events and AI cost rows kept under one
// anonymous ID. Each answers what it measured.
import { MINIMAL } from '../../packages/modules/src/identity/index.ts';
import { originalKey } from '../../packages/modules/src/uploads/files.ts';
import { createStorage } from '../../packages/storage/src/index.ts';
import type { Family } from './family.ts';
import { check, type Result, result } from './result.ts';
import { type Stack, until } from './stack.ts';

const ACCOUNT = MINIMAL.account.id;

/** A tiny made-up PNG with a text chunk saying where it was taken (metadata to strip). */
function pngWithMetadata(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
    chunk('tEXt', Buffer.from('Location\0A made-up park', 'latin1')),
    chunk('IDAT', Buffer.from([120, 1, 1, 0, 0])),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 6. An image upload is processed on the worker, its original deleted, and it goes on a note. */
export async function upload(s: Stack): Promise<Result> {
  const r = result();
  const url = `/v1/uploads/note_image?accountId=${ACCOUNT}`;
  const gif = await s.member('POST', url, Buffer.from('GIF89a'), { 'content-type': 'image/gif' });
  check(r, gif.status === 415, `another type is refused (${gif.status})`);
  const image = pngWithMetadata();
  const sent = await s.member('POST', url, image, { 'content-type': 'image/png' });
  check(r, sent.status === 200, `the upload answered ${sent.status}`);
  const id: string = sent.json?.id;
  const done = await until(
    async () => (await s.member('GET', `/v1/uploads/${id}`)).json,
    (u) => ['ready', 'failed'].includes(u?.status),
  );
  r.measured.status = done?.status;
  check(r, done?.status === 'ready', 'it is processed');
  const original = await createStorage(s.t.app.env).get(originalKey(id));
  await original?.cancel();
  check(r, original === null, 'the original is deleted');
  const file = await s.member('GET', `/v1/uploads/${id}/file`);
  const kept = Buffer.from(file.raw);
  r.measured.bytes = { uploaded: image.length, kept: kept.length };
  check(r, file.status === 200 && kept.length > 0, 'the processed file reads back');
  check(r, !kept.includes('tEXt') && !kept.includes('made-up park'), 'its metadata is gone');
  const note = await s.member('POST', '/v1/notes', { body: 'The park, with a photo', imageId: id });
  check(r, note.json?.imageId === id, 'the image is on a note');
  return r;
}

/** 7. The member exports the account and downloads the ZIP. */
export async function exportAccount(s: Stack): Promise<Result> {
  const r = result();
  const asked = await s.member('POST', `/v1/accounts/${ACCOUNT}/privacy/exports`);
  check(r, asked.status === 200, `asking answered ${asked.status}`);
  const id: string = asked.json?.id;
  const ready = await until(
    async () => {
      const list = await s.member('GET', `/v1/accounts/${ACCOUNT}/privacy/requests`);
      return (list.json?.items ?? []).find((q: { id: string }) => q.id === id);
    },
    (q) => ['ready', 'failed'].includes(q?.status),
  );
  r.measured.status = ready?.status;
  check(r, ready?.status === 'ready', 'the export is made');
  const zip = await s.member('GET', `/v1/privacy/requests/${id}/download`);
  const bytes = Buffer.from(zip.raw);
  const files = ['notes/notes.json', 'consent/consents.json', 'devices/', 'uploads/'];
  r.measured.zip = { bytes: bytes.length, has: files.filter((f) => bytes.includes(f)) };
  check(r, zip.status === 200 && bytes.subarray(0, 2).toString() === 'PK', 'the ZIP downloads');
  check(
    r,
    files.every((f) => bytes.includes(f)),
    'it holds the notes, consents, devices and uploads',
  );
  const mail = s.worker.outbox.findLast(
    (m) => m.to === MINIMAL.member.email && m.template?.includes('privacy'),
  );
  r.measured.email = mail?.subject;
  return r;
}

const count = async (s: Stack, table: string) =>
  (await s.sql<{ n: number }>(`select count(*)::int n from ${table}`))[0]?.n ?? 0;

/** 8. The member deletes the account: unusable at once, gone after the hold, events and AI rows kept anonymous. */
export async function deleteAccount(s: Stack, family: Family): Promise<Result> {
  const r = result();
  const kept = { events: await count(s, 'events'), aiCalls: await count(s, 'ai_calls') };
  const asked = await s.member('POST', `/v1/accounts/${ACCOUNT}/privacy/deletions`, {});
  check(r, asked.status === 200, `asking answered ${asked.status}`);
  const id: string = asked.json?.id;
  r.measured.holdUntil = asked.json?.holdUntil;
  const device = await s.device(family.secret, family.profileId)('GET', '/v1/notes');
  check(r, device.status >= 400, `the device stops at once (${device.status})`);

  const [done] = await until(
    () =>
      s.sql<{ status: string; account_id: string }>(
        'select status, account_id from privacy_requests where id = ?',
        [id],
      ),
    (rows) => ['done', 'failed'].includes(rows[0]?.status ?? ''),
    150_000,
  );
  r.measured.status = done?.status;
  check(r, done?.status === 'done', 'the deletion ran after the hold');
  const anon = done?.account_id ?? '';
  const left = await s.sql<{ n: number }>(
    `select (select count(*) from accounts where id = ?) + (select count(*) from users where id = ?)
      + (select count(*) from notes where account_id = ?) + (select count(*) from profiles where account_id = ?)
      + (select count(*) from devices where account_id = ?) + (select count(*) from uploads where account_id = ?) ::int n`,
    [ACCOUNT, MINIMAL.member.id, ACCOUNT, ACCOUNT, ACCOUNT, ACCOUNT],
  );
  check(
    r,
    Number(left[0]?.n) === 0,
    'the account, its member, profiles, devices, notes and uploads are gone',
  );
  const after = { events: await count(s, 'events'), aiCalls: await count(s, 'ai_calls') };
  const [anonymous] = await s.sql<{ events: number; calls: number }>(
    `select (select count(*) from events where actor_id = ? or account_id::text = ?)::int events,
            (select count(*) from ai_calls where person_ref = ? and input is null)::int calls`,
    [anon, anon, anon],
  );
  r.measured.kept = { before: kept, after, underAnonymousId: anonymous };
  check(
    r,
    after.events >= kept.events && after.aiCalls === kept.aiCalls,
    'events and AI cost rows are kept',
  );
  check(
    r,
    (anonymous?.events ?? 0) > 0 && (anonymous?.calls ?? 0) > 0,
    'they are kept under the anonymous ID',
  );
  check(r, (await s.signIn()) !== 200, 'the member can no longer sign in');
  return r;
}
