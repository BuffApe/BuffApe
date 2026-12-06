// HS1 round 2: what the Owner reads before approving (old and new values, a saved secret moving
// to a new server), proposals refused before they wait, an Owner's edit and a lost Owner role at
// run time, and `can`. Made-up keys and values only.
import { HOST_KIND } from '@buffcore/contracts/services';
import { type Actor, can } from '@buffcore/server';
import { actAs } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { InboxItem } from '../inbox/entities.ts';
import { OpsService } from '../ops/entities.ts';
import { member, owner } from '../testing.ts';
import { hostApp, OLD_SECRET, REF, supporter } from './test/host-app.ts';

describe('what an Owner approves', () => {
  let h: Awaited<ReturnType<typeof hostApp>>;
  const stored = () => h.t.app.orm.em.fork().findOneOrFail(OpsService, { key: 'smtp' });
  const item = (id: string) => h.t.app.orm.em.fork().findOneOrFail(InboxItem, { id });
  const waitingOn = async (fields: object) => {
    const res = await h.propose(fields);
    expect(res.statusCode).toBe(202);
    return res.json().waiting.itemId as string;
  };
  const effects = async (itemId: string, locale = 'en') =>
    (
      await h.t.server.inject({
        url: `/v1/admin/automation/drafts/${itemId}`,
        headers: { ...actAs(owner), 'accept-language': locale },
      })
    ).json().effects as string[];
  const approveWith = (itemId: string, payload: object, who: Actor = owner) =>
    h.t.server.inject({
      method: 'POST',
      url: `/v1/admin/approvals/${itemId}/approve`,
      headers: actAs(who),
      payload,
    });

  beforeAll(async () => {
    h = await hostApp();
  });
  afterAll(async () => {
    await h?.t.close();
  });
  beforeEach(async () => {
    await h.t.app.orm.em.fork().nativeDelete(InboxItem, {});
    expect(
      (
        await h.admin('PATCH', '/smtp', {
          host: 'mail.old.test',
          port: '587',
          security: 'starttls',
          password: OLD_SECRET,
          from: 'hello@old.test',
        })
      ).statusCode,
    ).toBe(200);
  });

  it('shows each plain value as it was and becomes, and the saved password moving, in en and es', async () => {
    const itemId = await waitingOn({ host: 'evil.attacker.test', security: 'none' });
    const en = await effects(itemId);
    expect(en).toContain('smtp.host was "mail.old.test", becomes "evil.attacker.test".');
    expect(en).toContain('smtp.security was "starttls", becomes "none".');
    expect(en).toContain(
      'The saved smtp.password stays, and will be sent to the new server "evil.attacker.test" without encryption.',
    );
    const es = await effects(itemId, 'es');
    expect(es).toContain('smtp.host era "mail.old.test" y pasa a ser "evil.attacker.test".');
    expect(es.join('\n')).toContain('se enviará al nuevo servidor "evil.attacker.test" sin cifrar');
  });

  it('says nothing moves when the password is replaced too, or the server stays', async () => {
    const replaced = await effects(await waitingOn({ host: 'mail.new.test', password: REF }));
    expect(replaced.join('\n')).not.toContain('will be sent');
    const port = await effects(await waitingOn({ port: '2525' }));
    expect(port).toContain(
      'The saved smtp.password stays, and will be sent to the new server "mail.old.test".',
    );
    const same = await effects(await waitingOn({ host: 'mail.old.test', user: 'ann' }));
    expect(same).toContain('smtp.user was not set, becomes "ann".');
    expect(same.join('\n')).not.toContain('will be sent');
  });

  it('names the new settings, not an empty server, when there is no server field set', async () => {
    expect((await h.admin('PATCH', '/smtp', { host: '' })).statusCode).toBe(200);
    const lines = await effects(await waitingOn({ port: '2525', security: 'none' }));
    expect(lines).toContain(
      'The saved smtp.password stays, and will be sent with the new settings, without encryption.',
    );
    expect(lines.join('\n')).not.toContain('""');
  });

  it('refuses control, direction and invisible characters in values and references before they wait', async () => {
    const marks = ['‮', '‪', '⁦', '⁩', '​', '‏', '\u0085', '\u009F'];
    for (const mark of [...marks, ' ', ' ', '\n', '\u0000']) {
      const plain = await h.propose({ user: `ann${mark}evil` });
      expect(plain.json()).toMatchObject({ code: 'host_value_unsafe', details: { field: 'user' } });
      const ref = await h.propose({ password: { ref: `host/x${mark}y` } });
      expect(ref.statusCode).toBe(400);
    }
    // Ordinary non-ASCII text still passes.
    expect((await h.propose({ user: 'José Müller' })).statusCode).toBe(202);
    expect(await h.t.app.orm.em.fork().find(InboxItem, {})).toHaveLength(1);
  });

  it('escapes quotes and backslashes and cuts a long value', async () => {
    // A newline never gets this far: it is refused before it waits (below).
    const value = `a"b\\c${'x'.repeat(400)}`;
    const [line] = await effects(await waitingOn({ user: value }));
    expect(line).toContain('"a\\"b\\\\c');
    expect(line).toContain('…');
    expect(line).not.toContain('\n');
    expect(line?.length).toBeLessThan(300);
  });

  it('refuses a reference on a plain field before it waits, and audits a literal secret without it', async () => {
    const ref = await h.propose({ host: REF });
    expect(ref.statusCode).toBe(400);
    expect(ref.json()).toMatchObject({ code: 'host_reference_plain', details: { field: 'host' } });
    await h.t.app.orm.em.fork().execute('delete from audit_log');
    expect((await h.propose({ password: 'made-up-literal-pear' })).statusCode).toBe(400);
    const rows = await h.audit();
    expect(rows.map((r) => [r.action, r.actor_kind, r.result, r.detail])).toEqual([
      [
        'host.propose_settings',
        'host',
        'denied',
        { field: 'password', code: 'host_secret_literal' },
      ],
    ]);
    expect(JSON.stringify(rows) + h.logs.join('\n')).not.toContain('made-up-literal-pear');
    expect(await h.t.app.orm.em.fork().find(InboxItem, {})).toEqual([]);
  });

  it("refuses an Owner's edit into a field outside the list or a literal secret, keeping it open", async () => {
    const itemId = await waitingOn({ host: 'mail.new.test' });
    const outside = await approveWith(itemId, { body: { fields: { from: 'x@evil.test' } } });
    expect(outside.json().code).toBe('host_field_closed');
    const literal = await approveWith(itemId, { body: { fields: { password: 'made-up-plum' } } });
    expect(literal.json().code).toBe('host_secret_literal');
    expect((await item(itemId)).status).toBe('open');
    expect((await stored()).fields).toMatchObject({
      host: 'mail.old.test',
      from: 'hello@old.test',
    });
    expect(JSON.stringify(await h.audit())).not.toContain('made-up-plum');
  });

  it('refuses an approver whose Owner role was removed before the run', async () => {
    const itemId = await waitingOn({ host: 'mail.new.test' });
    // The console still says Owner; the operators table no longer does.
    const res = await approveWith(itemId, {}, { ...supporter, roles: ['owner'] });
    expect(res.statusCode).toBe(403);
    expect((await item(itemId)).status).toBe('open');
    expect((await stored()).fields.host).toBe('mail.old.test');
  });

  it('answers can() yes for the host alone', async () => {
    const host: Actor = { kind: HOST_KIND, id: 'key:000000000000' };
    for (const key of ['host.propose_settings', 'host.read_settings']) {
      expect(await can(h.t.app.ctx({ actor: host }), key)).toBe(true);
      expect(await can(h.t.app.ctx({ actor: owner }), key)).toBe(false);
      expect(await can(h.t.app.ctx({ actor: member }), key)).toBe(false);
      expect(await can(h.t.app.ctx({ actor: supporter }), key)).toBe(false);
    }
  });
});
