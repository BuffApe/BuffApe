// "Report a problem": a member or a profile on a device reports from the app; the product's
// category decides whether it lands in Support or in Safety as a flag, in one transaction; five an
// hour per person; the text stays on the report (never in a log, an event, a stored row elsewhere
// or Redis); opening one is an audited read; an Owner closes one without a reply, with a note; an
// account's export lists its reports and a deletion takes them; the migration's way back. Made-up
// people, IDs and words only.
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { type Actor, type App, redact } from '@buffcore/server';
import { actAs, createTestApp, type TestApp, testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import errors from '../errors/manifest.ts';
import events from '../events/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { notificationsModule } from '../notifications/manifest.ts';
import { privacyModule } from '../privacy/manifest.ts';
import { safetyModule } from '../safety/manifest.ts';
import { profileOn as acting, deviceKindsModule, deviceOn } from '../shared/test/kinds.ts';
import { deleteAccount, deleteProfile, exportFiles } from '../shared/test/privacy.ts';
import { InboxItem, ProblemReport } from './entities.ts';
import { inboxModule } from './manifest.ts';
import { openItem } from './service.ts';

const OWNER = uuidv7();
const owner = actAs({ kind: 'operator', id: OWNER, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });

interface Person {
  id: string;
  accountId: string;
  headers: Record<string, string>;
}
/** A member; without a language of their own, the request's `accept-language` decides. */
const member = (locale?: string): Person => {
  const id = uuidv7();
  const accountId = uuidv7();
  const actor: Actor = { kind: 'member', id, accountIds: [accountId], ...(locale && { locale }) };
  return { id, accountId, headers: actAs(actor) };
};
const profileOn = (accountId: string): Person => {
  const id = uuidv7();
  return { id, accountId, headers: actAs(acting(uuidv7(), accountId, id, 'es')) };
};

/** Every log line the app writes, at every level, until `stop()`. */
function captureLogs(app: App) {
  const lines: string[] = [];
  const log = app.log as unknown as Record<symbol, unknown> & { level: string };
  let owner: object | null = log;
  let sym: symbol | undefined;
  while (owner && !sym) {
    sym = Object.getOwnPropertySymbols(owner).find((s) => s.description === 'pino.stream');
    if (!sym) owner = Object.getPrototypeOf(owner);
  }
  if (!sym || !owner) throw new Error('no pino stream to capture');
  const stream = (owner as Record<symbol, unknown>)[sym];
  const level = log.level;
  (owner as Record<symbol, unknown>)[sym] = { write: (line: string) => void lines.push(line) };
  log.level = 'trace';
  return {
    lines,
    stop() {
      (owner as Record<symbol, unknown>)[sym as symbol] = stream;
      log.level = level;
    },
  };
}

describe('report a problem', () => {
  let t: TestApp;
  const send = (person: Person | Record<string, string>, payload: Record<string, unknown>) =>
    t.server.inject({
      method: 'POST',
      url: '/v1/reports',
      payload,
      headers: 'headers' in person ? (person.headers as Record<string, string>) : person,
    });
  const get = (id: string, headers: Record<string, string> = owner) =>
    t.server.inject({ url: `/v1/admin/inbox/${id}`, headers });
  const close = (
    id: string,
    payload: Record<string, unknown>,
    headers: Record<string, string> = owner,
  ) => t.server.inject({ method: 'POST', url: `/v1/admin/inbox/${id}/close`, payload, headers });
  const supportList = async (query = '') => {
    const res = await t.server.inject({ url: `/v1/admin/reports?${query}`, headers: owner });
    expect(res.statusCode).toBe(200);
    return res.json() as { items: Record<string, unknown>[]; nextCursor: string | null };
  };
  const sql = <R = Record<string, unknown>>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const itemOf = (reportId: string) =>
    t.app.orm.em.fork().findOneOrFail(InboxItem, { ref: `report:${reportId}` });
  const auditRows = (action: string, id: string) =>
    sql<{ actor_id: string; result: string }>(
      'select actor_id, result from audit_log where action = ? and object_id = ? order by at',
      [action, id],
    );

  /** Every stored row outside `problem_reports`, and every Redis value, that holds `words`. */
  async function foundElsewhere(words: string): Promise<string[]> {
    const tables = await sql<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'problem_reports'",
    );
    const found: string[] = [];
    for (const { table_name: name } of tables) {
      const [row] = await sql<{ n: string }>(
        `select count(*) as n from "${name}" x where x::text like ?`,
        [`%${words}%`],
      );
      if (Number(row?.n)) found.push(name);
    }
    for (const key of await testRedisKeys(t.app.redis, `${t.app.keyPrefix}*`)) {
      const type = await t.app.redis.type(key);
      const value =
        type === 'string'
          ? await t.app.redis.get(key)
          : type === 'hash'
            ? JSON.stringify(await t.app.redis.hgetall(key))
            : '';
      if (value?.includes(words)) found.push(`redis ${key}`);
    }
    return found;
  }

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identity,
        audit,
        events,
        errors,
        // Privacy owns the hook points the inbox answers; a category that lands as a flag needs
        // safety, which pages through notifications. The inbox comes after them, so its
        // migrations go down first.
        privacyModule(),
        notificationsModule(),
        inboxModule({
          reports: {
            problem: { as: 'report' },
            question: { as: 'report' },
            worry: { as: 'flag', severity: 'high' },
          },
        }),
        safetyModule(),
        deviceKindsModule,
      ],
    });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('lands in Support by its category, with its category in the item and its words only on the report', async () => {
    const lucia = member('es');
    const words = 'The suggested title vanished from my note. Plum-kettle 41.';
    const res = await send(lucia, {
      category: 'problem',
      text: `  ${words}\n`,
      ref: 'session:abc-123',
    });
    expect(res.statusCode).toBe(200);
    const { id, displayId } = res.json();
    expect(displayId).toMatch(/^IN-[A-Z2-9]{6}$/);

    const item = await itemOf(id);
    expect(item).toMatchObject({
      kind: 'report',
      displayId,
      status: 'open',
      subject: 'Report: problem',
      accountId: lucia.accountId,
      detail: { category: 'problem' },
    });
    expect(item.profileId ?? null).toBeNull();
    expect(item.severity ?? null).toBeNull();

    const report = await t.app.orm.em.fork().findOneOrFail(ProblemReport, { id });
    expect(report).toMatchObject({
      itemId: item.id,
      category: 'problem',
      reportText: words,
      ref: 'session:abc-123',
      locale: 'es',
      userId: lucia.id,
      accountId: lucia.accountId,
    });

    const listed = (await supportList('status=open')).items.find((r) => r.id === id);
    expect(listed).toEqual({
      id,
      itemId: item.id,
      displayId,
      category: 'problem',
      locale: 'es',
      userId: lucia.id,
      profileId: null,
      accountId: lucia.accountId,
      createdAt: expect.any(String),
      status: 'open',
      resolution: null,
      resolvedAt: null,
      resolvedBy: null,
      // No automation here, so no reply is drafted.
      drafting: false,
      noDraft: null,
    });
    const inbox = await t.server.inject({ url: '/v1/admin/inbox?kind=report', headers: owner });
    expect(inbox.json().items.map((i: { id: string }) => i.id)).toContain(item.id);
    expect(inbox.body).not.toContain('Plum-kettle');
  });

  it('lands in Safety as a flag of the category’s severity, for a profile on a device; never in Support', async () => {
    const family = member();
    const ama = profileOn(family.accountId);
    const res = await send(ama, {
      category: 'worry',
      text: 'Someone in the game said mean things.',
    });
    expect(res.statusCode).toBe(200);
    const { id } = res.json();

    const item = await itemOf(id);
    expect(item).toMatchObject({
      kind: 'flag',
      severity: 'high',
      status: 'open',
      subject: 'Report: worry',
      accountId: family.accountId,
      profileId: ama.id,
      detail: { category: 'worry', type: 'report' },
    });
    const report = await t.app.orm.em.fork().findOneOrFail(ProblemReport, { id });
    expect(report).toMatchObject({ profileId: ama.id, accountId: family.accountId, locale: 'es' });
    expect(report.userId ?? null).toBeNull();

    const safety = await t.server.inject({
      url: '/v1/admin/inbox?kind=flag&status=open&order=severity',
      headers: owner,
    });
    expect(safety.json().items[0]).toMatchObject({ id: item.id, severity: 'high' });
    expect((await supportList()).items.map((r) => r.id)).not.toContain(id);
  });

  it('commits the item and the report together: a failing report leaves no item, and no words in a log or error report', async () => {
    const before = await t.app.orm.em.fork().count(InboxItem, {});
    const words = 'Refuse-me: my teacher Ms Quill said\n    at school (my essay:1:2) it was late.';
    // As Postgres does for a broken constraint, the error's detail holds the row, words and all.
    await sql(`create function refuse_report() returns trigger language plpgsql as $$
      begin
        if new.report_text like 'Refuse-me%' then
          raise exception 'reports are refused here' using detail = 'Failing row contains ' || new::text;
        end if;
        return new;
      end $$`);
    await sql(
      'create trigger refuse_report before insert on problem_reports for each row execute function refuse_report()',
    );
    const logs = captureLogs(t.app);
    try {
      for (const category of ['problem', 'worry']) {
        const res = await send(member(), { category, text: words });
        expect(res.statusCode).toBe(500);
        expect(res.body).not.toContain('Ms Quill');
      }
    } finally {
      logs.stop();
      await sql('drop trigger refuse_report on problem_reports');
      await sql('drop function refuse_report');
    }
    expect(await t.app.orm.em.fork().count(InboxItem, {})).toBe(before);
    expect(logs.lines.join('\n')).toContain('reports are refused here');
    expect(await sql('select id from error_groups')).not.toEqual([]);
    for (const part of ['Ms Quill', 'my essay']) {
      expect(logs.lines.filter((line) => line.includes(part))).toEqual([]);
      expect(await foundElsewhere(part)).toEqual([]);
    }
  });

  it('keeps the words out of every log, event, audit row, item, other row and Redis', async () => {
    const words = 'Ostrich-lantern: the app logs me out after every lesson.';
    const kofi = member();
    const logs = captureLogs(t.app);
    let reportId = '';
    let itemId = '';
    try {
      const sent = await send(
        { ...kofi.headers, 'idempotency-key': uuidv7() },
        { category: 'question', text: words },
      );
      expect(sent.statusCode).toBe(200);
      reportId = sent.json().id;
      itemId = (await itemOf(reportId)).id;
      // Opening it (audited) and closing it (audited, with a note) write rows, never the words.
      expect((await get(itemId)).json().report.text).toBe(words);
      expect((await close(itemId, { note: 'Answered by phone.' })).statusCode).toBe(200);
      // Refused ones too.
      expect((await send(kofi, { category: 'nope', text: words })).statusCode).toBe(400);
      expect(
        (await send(kofi, { category: 'problem', text: `${words}${'x'.repeat(2000)}` })).statusCode,
      ).toBe(400);
      expect((await send(support, { category: 'problem', text: words })).statusCode).toBe(403);
    } finally {
      logs.stop();
    }
    expect(logs.lines.join('\n')).toContain('POST /v1/reports');
    expect(logs.lines.filter((line) => line.includes('Ostrich-lantern'))).toEqual([]);
    expect(await foundElsewhere('Ostrich-lantern')).toEqual([]);
    expect(
      (await sql('select report_text from problem_reports where id = ?', [reportId]))[0],
    ).toEqual({
      report_text: words,
    });
    // Marked under a name no other row uses: logs and stored AI payloads drop it by key.
    expect(redact({ reportText: words, text: 'Shorter, please.' })).toEqual({
      reportText: '[redacted]',
      text: 'Shorter, please.',
    });
  });

  it('takes five an hour per person: the sixth is refused, in the reader’s language; others still report', async () => {
    const mia = member();
    for (let n = 1; n <= 5; n++) {
      expect((await send(mia, { category: 'problem', text: `Report ${n}` })).statusCode).toBe(200);
    }
    const sixth = await send(mia, { category: 'problem', text: 'Report 6' });
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json()).toMatchObject({
      code: 'too_many_reports',
      messageKey: 'inbox.errors.tooManyReports',
      message: "You've already sent 5 reports this hour. Please try again later.",
    });
    const es = await send(
      { ...mia.headers, 'accept-language': 'es' },
      { category: 'problem', text: 'Informe 7' },
    );
    expect(es.statusCode).toBe(429);
    expect(es.json().message).toContain('Ya enviaste 5 informes');
    expect(await t.app.orm.em.fork().count(ProblemReport, { userId: mia.id })).toBe(5);

    // The same account's profile, and another member, count on their own.
    expect(
      (await send(profileOn(mia.accountId), { category: 'problem', text: 'Mine' })).statusCode,
    ).toBe(200);
    expect((await send(member(), { category: 'problem', text: 'Mine too' })).statusCode).toBe(200);
  });

  it('is for members and profiles on a device, with a known category and plain text', async () => {
    const zoe = member();
    const device = actAs(deviceOn(uuidv7(), zoe.accountId));
    const subject = { type: 'profile', id: uuidv7() };
    const preview = actAs({ kind: 'member', id: uuidv7(), preview: { subject } });
    const ok = { category: 'problem', text: 'Fine words.' };
    expect((await send({}, ok)).statusCode).toBe(401);
    for (const headers of [owner, support, device, preview]) {
      expect((await send(headers, ok)).statusCode).toBe(403);
    }

    const unknown = await send(zoe, { category: 'billing', text: 'Fine words.' });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({
      code: 'validation_failed',
      details: { unknownCategory: 'billing', categories: ['problem', 'question', 'worry'] },
    });
    for (const body of [
      {},
      { category: 'problem' },
      { category: 'problem', text: '   ' },
      { category: 'problem', text: 'x'.repeat(2001) },
      { category: 'problem', text: 'A NUL \u0000 here' },
      { category: 'Problem!', text: 'Fine words.' },
      { category: 'problem', text: 'Fine words.', ref: 'my session with Ms Quill' },
      { category: 'problem', text: 'Fine words.', ref: 'session:' },
    ]) {
      const res = await send(zoe, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(res.json().code).toBe('validation_failed');
    }
    const tooLong = { category: 'problem', text: 'x'.repeat(2001) };
    const english = await send(zoe, tooLong);
    const spanish = await send({ ...zoe.headers, 'accept-language': 'es' }, tooLong);
    expect(english.json().details.issues).toEqual([
      { path: 'body/text', message: expect.stringContaining('2000') },
    ]);
    expect(spanish.json().details.issues[0].message).toContain('2000');
    expect(spanish.json().details.issues[0].message).not.toBe(
      english.json().details.issues[0].message,
    );
    expect((await send(zoe, { category: 'problem', text: 'x'.repeat(2000) })).statusCode).toBe(200);
    expect(await t.app.orm.em.fork().count(ProblemReport, { userId: zoe.id })).toBe(1);

    for (const headers of [zoe.headers, profileOn(zoe.accountId).headers]) {
      const categories = await t.server.inject({ url: '/v1/reports/categories', headers });
      expect(categories.json()).toEqual({ categories: ['problem', 'question', 'worry'] });
    }
  });

  it('opens a report, in Support or as a flag, as an audited read with its words; only for the Owner', async () => {
    const ben = member();
    const words = 'The reading timer kept going after I stopped.';
    const reportId = (
      await send(ben, { category: 'problem', text: words, ref: 'session:s-9' })
    ).json().id;
    const item = await itemOf(reportId);
    const READ = 'inbox.get_item';

    const opened = (await get(item.id)).json();
    expect(opened).toMatchObject({
      kind: 'report',
      audited: true,
      detail: { category: 'problem' },
      report: {
        id: reportId,
        category: 'problem',
        text: words,
        ref: 'session:s-9',
        locale: 'en',
        userId: ben.id,
        profileId: null,
        accountId: ben.accountId,
        createdAt: expect.any(String),
      },
    });
    expect(opened).not.toHaveProperty('note');
    expect(await auditRows(READ, item.id)).toEqual([{ actor_id: OWNER, result: 'ok' }]);
    expect((await get(item.id, support)).statusCode).toBe(403);
    expect(await auditRows(READ, item.id)).toHaveLength(1);

    const flagged = (
      await send(profileOn(ben.accountId), { category: 'worry', text: 'Scared.' })
    ).json();
    const flag = await itemOf(flagged.id);
    expect((await get(flag.id)).json()).toMatchObject({
      kind: 'flag',
      audited: true,
      report: { id: flagged.id, text: 'Scared.', category: 'worry' },
    });
    expect(await auditRows(READ, flag.id)).toHaveLength(1);

    const review = await openItem(t.app.ctx(), { kind: 'set_review', subject: 'Set', ref: 'x:1' });
    const plain = (await get(review.id)).json();
    expect(plain.audited).toBe(false);
    expect(plain).not.toHaveProperty('report');
  });

  it('closes a report without a reply, with a note, once; only the Owner, only reports', async () => {
    const ana = member();
    const reportId = (
      await send(ana, { category: 'question', text: 'Is there a dark mode?' })
    ).json().id;
    const item = await itemOf(reportId);

    for (const body of [{}, { note: '   ' }, { note: 'x'.repeat(2001) }]) {
      expect((await close(item.id, body)).statusCode).toBe(400);
    }
    expect((await close(item.id, { note: 'No.' }, support)).statusCode).toBe(403);
    expect((await close(item.id, { note: 'No.' }, ana.headers)).statusCode).toBe(403);
    expect((await get(item.id)).json().status).toBe('open');

    const note = 'Asked twice; answered in the help pages.';
    expect((await close(item.id, { note: ` ${note} ` })).json()).toEqual({ ok: true });
    expect((await get(item.id)).json()).toMatchObject({
      status: 'resolved',
      resolution: 'closed',
      resolvedBy: OWNER,
      note,
    });
    const listed = (await supportList('status=resolved&order=newest')).items[0];
    expect(listed).toMatchObject({ id: reportId, status: 'resolved', resolution: 'closed' });
    expect(listed).not.toHaveProperty('note');
    expect((await supportList('status=open')).items.map((r) => r.id)).not.toContain(reportId);

    const again = await close(item.id, { note: 'Me too.' }, { ...owner, 'accept-language': 'es' });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'report_closed' });
    expect(again.json().message).toContain('ya cerró');
    expect((await get(item.id)).json().note).toBe(note);

    const flagged = (
      await send(profileOn(ana.accountId), { category: 'worry', text: 'Hm.' })
    ).json();
    const flag = await itemOf(flagged.id);
    expect((await close(flag.id, { note: 'Not here.' })).statusCode).toBe(404);
    const review = await openItem(t.app.ctx(), { kind: 'set_review', subject: 'Set', ref: 'x:2' });
    expect((await close(review.id, { note: 'Not here.' })).statusCode).toBe(404);
    expect((await close(uuidv7(), { note: 'Not here.' })).statusCode).toBe(404);
    expect((await get(flag.id)).json().status).toBe('open');

    const closes = await auditRows('inbox.close_report', item.id);
    expect(closes.filter((r) => r.result === 'ok')).toEqual([{ actor_id: OWNER, result: 'ok' }]);
  });

  it('lists Support oldest first or newest first, by status, across pages', async () => {
    await sql(
      "update inbox_items set status = 'resolved', resolution = 'closed' where kind = 'report'",
    );
    const tick = () => new Promise((resolve) => setTimeout(resolve, 3));
    const sent: string[] = [];
    for (const n of [1, 2, 3]) {
      sent.push((await send(member(), { category: 'problem', text: `Order ${n}` })).json().id);
      await tick();
    }
    const first = await supportList('status=open&limit=2');
    expect(first.items.map((r) => r.id)).toEqual(sent.slice(0, 2));
    const second = await supportList(`status=open&limit=2&cursor=${first.nextCursor}`);
    expect(second.items.map((r) => r.id)).toEqual([sent[2]]);
    expect(second.nextCursor).toBeNull();
    const newest = await supportList('status=open&order=newest&limit=2');
    expect(newest.items.map((r) => r.id)).toEqual([sent[2], sent[1]]);
    expect(
      (await supportList(`status=open&order=newest&cursor=${newest.nextCursor}`)).items.map(
        (r) => r.id,
      ),
    ).toEqual([sent[0]]);
    expect((await t.server.inject({ url: '/v1/admin/reports', headers: support })).statusCode).toBe(
      403,
    );
  });

  it('exports an account’s reports in Support with their words, never one that became a flag; deletion takes them', async () => {
    const family = member();
    const child = profileOn(family.accountId);
    const mine = (await send(family, { category: 'problem', text: 'Parent words.' })).json().id;
    const childs = (
      await send(child, { category: 'question', text: 'Child words.', ref: 'session:k-1' })
    ).json().id;
    const worried = (await send(child, { category: 'worry', text: 'Worried words.' })).json().id;
    const other = member();
    const theirs = (await send(other, { category: 'problem', text: 'Other words.' })).json().id;

    const exported = (await exportFiles(t.app, family.accountId))['inbox/reports.json'];
    expect(exported).toEqual([
      expect.objectContaining({
        id: mine,
        text: 'Parent words.',
        userId: family.id,
        category: 'problem',
      }),
      expect.objectContaining({
        id: childs,
        text: 'Child words.',
        profileId: child.id,
        ref: 'session:k-1',
      }),
    ]);
    expect(JSON.stringify(exported)).not.toContain(worried);

    const reports = () =>
      sql<{ id: string }>('select id from problem_reports where id = any(array[?]::uuid[])', [
        [mine, childs, worried, theirs],
      ]).then((rows) => rows.map((r) => r.id).sort());
    const ctx = t.app.ctx();
    await ctx.em.transactional((em) =>
      deleteProfile(
        { ...ctx, em },
        { profileId: child.id, accountId: family.accountId, anonymousId: uuidv7() },
      ),
    );
    expect(await reports()).toEqual([mine, theirs].sort());
    expect(await t.app.orm.em.fork().count(InboxItem, { ref: `report:${worried}` })).toBe(0);

    await ctx.em.transactional((em) =>
      deleteAccount(
        { ...ctx, em },
        { accountId: family.accountId, userIds: [family.id], anonymousId: uuidv7() },
      ),
    );
    expect(await reports()).toEqual([theirs]);
    expect(await foundElsewhere('Parent words')).toEqual([]);
    expect(await t.app.orm.em.fork().count(InboxItem, { ref: `report:${mine}` })).toBe(0);
    expect(await t.app.orm.em.fork().count(InboxItem, { ref: `report:${theirs}` })).toBe(1);
  });

  // Last: it takes the table away and puts it back.
  it('migrates problem_reports down and up again', async () => {
    const em = t.app.orm.em.fork();
    const exists = async () =>
      (
        await em.execute<{ n: string }[]>(
          "select count(*) as n from information_schema.tables where table_name = 'problem_reports'",
        )
      )[0]?.n;
    expect(Number(await exists())).toBe(1);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('inbox/0003-reports');
    expect(Number(await exists())).toBe(0);
    expect(await em.count(InboxItem, {})).toBeGreaterThan(0);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual(['inbox/0003-reports']);
    expect(Number(await exists())).toBe(1);
  });
});
