// HS1: the host's agent reads the allow-listed fields of one service and proposes a change; only
// an Owner's approval applies it; a secret is only ever the host's reference; every step is
// audited without values (docs/plans/hs1-table.md). Made-up keys and values only.
import { actAs } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { InboxItem } from '../inbox/entities.ts';
import { OpsService } from '../ops/entities.ts';
import { secretsOf } from '../ops/service-secrets.ts';
import { MINIMAL } from '../testing.ts';
import { HOST_KEY, hostApp, OLD_SECRET, REF, SENTINEL, supporter } from './test/host-app.ts';

describe("the host's path", () => {
  let h: Awaited<ReturnType<typeof hostApp>>;
  const stored = () => h.t.app.orm.em.fork().findOneOrFail(OpsService, { key: 'smtp' });
  const items = () => h.t.app.orm.em.fork().find(InboxItem, {});
  const waitingOn = async (fields: object) => {
    const res = await h.propose(fields);
    expect(res.statusCode).toBe(202);
    return res.json().waiting.itemId as string;
  };

  beforeAll(async () => {
    h = await hostApp();
  });
  afterAll(async () => {
    await h?.t.close();
  });
  beforeEach(async () => {
    await h.t.app.orm.em.fork().nativeDelete(InboxItem, {});
    await h.setRules(null);
    const saved = await h.admin('PATCH', '/smtp', {
      host: 'mail.old.test',
      port: '587',
      security: 'starttls',
      password: OLD_SECRET,
      from: 'hello@old.test',
    });
    expect(saved.statusCode).toBe(200);
  });

  it('reads plain fields of its service, a secret only as set, and nothing outside the list', async () => {
    const res = await h.read();
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.service).toBe('smtp');
    expect(body.fields.map((f: { key: string }) => f.key)).toEqual([
      'host',
      'port',
      'security',
      'user',
      'password',
    ]);
    expect(body.fields.find((f: { key: string }) => f.key === 'host').value).toBe('mail.old.test');
    expect(body.fields.find((f: { key: string }) => f.key === 'password')).toMatchObject({
      secret: true,
      set: true,
      value: null,
    });
    // `from` is not on the list, and another service never shows.
    expect(res.body).not.toContain('hello@old.test');
    expect(res.body).not.toContain(OLD_SECRET);
    expect(res.body).not.toContain('resend');
  });

  it('proposes a change that waits, and applies only when an Owner approves, binding a reference', async () => {
    h.resolver.mockClear();
    const itemId = await waitingOn({ host: 'mail.new.test', port: '2525', password: REF });
    // Not applied before the approval.
    expect((await stored()).fields.host).toBe('mail.old.test');
    expect(secretsOf(await stored())).toEqual({ password: OLD_SECRET });
    // The Owner sees the proposed values, the secret as its reference.
    const draft = (await h.draft(itemId)).json();
    expect(draft.input.body.fields).toEqual({ host: 'mail.new.test', port: '2525', password: REF });
    expect(draft.effects.join('\n')).toContain('mail.new.test');
    expect(draft.effects.join('\n')).toContain(REF.ref);
    expect((await h.approve(itemId)).json()).toEqual({ resolution: 'approved' });
    const row = await stored();
    expect(row.fields).toMatchObject({
      host: 'mail.new.test',
      port: '2525',
      from: 'hello@old.test',
    });
    expect(secretsOf(row)).toEqual({ password: REF });
    expect(row.changedBy).toMatch(/^key:/);
    // The value behind the reference is never fetched to set it, nor stored or returned.
    expect(h.resolver).not.toHaveBeenCalled();
    const read = await h.read();
    expect(read.body).not.toContain(REF.ref);
    expect(read.body).not.toContain(SENTINEL);
  });

  it('refuses a field outside the list, a literal secret and an empty proposal, holding nothing', async () => {
    const closed = await h.propose({ from: 'evil@attacker.test' });
    expect(closed.statusCode).toBe(403);
    expect(closed.json()).toMatchObject({ code: 'host_field_closed', details: { field: 'from' } });
    const literal = await h.propose({ password: 'made-up-literal' });
    expect(literal.statusCode).toBe(400);
    expect(literal.json().code).toBe('host_secret_literal');
    expect(literal.body).not.toContain('made-up-literal');
    expect((await h.propose({})).json().code).toBe('host_nothing_proposed');
    expect(await items()).toEqual([]);
  });

  it('lets no other role approve, even when a rule names it, and the host never approves', async () => {
    const itemId = await waitingOn({ host: 'mail.support.test' });
    expect((await h.approve(itemId, actAs(supporter))).statusCode).toBe(403);
    expect((await h.approve(itemId, h.host)).statusCode).toBe(403);
    expect((await stored()).fields.host).toBe('mail.old.test');
    // An Owner's rule that lets support approve still doesn't let support apply it.
    expect(
      (await h.setRules([{ who: ['machines'], do: 'approve', approvers: ['support'] }])).statusCode,
    ).toBe(200);
    const ruled = await waitingOn({ host: 'mail.support.test' });
    const refused = await h.approve(ruled, actAs(supporter));
    expect(refused.statusCode).toBe(403);
    expect((await stored()).fields.host).toBe('mail.old.test');
    const item = await h.t.app.orm.em.fork().findOneOrFail(InboxItem, { id: ruled });
    expect(item.status).toBe('open');
  });

  it("can't run a proposal once the host's key changed", async () => {
    const itemId = await waitingOn({ host: 'mail.rotated.test' });
    const env = h.t.app.env as { APE_HOST_KEY_SHA256?: string };
    const hash = env.APE_HOST_KEY_SHA256;
    env.APE_HOST_KEY_SHA256 = 'f'.repeat(64);
    try {
      expect((await h.read()).statusCode).toBe(401);
      expect((await h.approve(itemId)).json().code).toBe('requester_gone');
    } finally {
      env.APE_HOST_KEY_SHA256 = hash;
    }
    expect((await stored()).fields.host).toBe('mail.old.test');
  });

  it('audits every read, proposal, approval and change without a value, and logs none', async () => {
    await h.t.app.orm.em.fork().execute('delete from audit_log');
    await h.read();
    const itemId = await waitingOn({ host: 'mail.audited.test', password: REF });
    await h.approve(itemId);
    const rows = (await h.audit()).filter((r) => r.action.startsWith('host.'));
    expect(rows.map((r) => [r.action, r.actor_kind, r.result, r.detail])).toEqual([
      ['host.read_settings', 'host', 'ok', null],
      ['host.propose_settings', 'host', 'ok', { waiting: itemId }],
      // The change itself: as the host, naming the Owner who approved it.
      ['host.propose_settings', 'host', 'ok', { approval: itemId, approvedBy: MINIMAL.owner.id }],
    ]);
    const said = JSON.stringify(await h.audit()) + h.logs.join('\n');
    for (const value of [
      'mail.audited.test',
      'mail.old.test',
      REF.ref,
      OLD_SECRET,
      SENTINEL,
      HOST_KEY,
    ])
      expect(said).not.toContain(value);
  });
});
